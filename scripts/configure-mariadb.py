#!/usr/bin/env python3
"""Verify an empty MariaDB schema and save the connection in the private Zone env file."""

import argparse
import getpass
import os
from pathlib import Path
import re
import stat
import subprocess
import sys
import tempfile
from urllib.parse import quote
import warnings


def option_value(value):
    return '"' + value.replace('\\', '\\\\').replace('"', '\\"') + '"'


def verify_database(host, port, database, username, password):
    # MariaDB reads credentials through an inherited anonymous Linux file descriptor.
    # The password never appears in a file on disk, argv or the child environment.
    options = {
        'host': host, 'port': str(port), 'database': database, 'user': username,
        'password': password, 'protocol': 'TCP', 'ssl': '1', 'ssl-verify-server-cert': '1',
    }
    config = '[client]\n' + ''.join(f'{key}={option_value(value)}\n' for key, value in options.items())
    query = '''
        SELECT DEFAULT_COLLATION_NAME, (SELECT COUNT(*) FROM information_schema.TABLES
          WHERE TABLE_SCHEMA = DATABASE())
        FROM information_schema.SCHEMATA WHERE SCHEMA_NAME = DATABASE();
        SHOW SESSION STATUS LIKE 'Ssl_cipher';
    '''
    with os.fdopen(os.memfd_create('mariadb-client', os.MFD_CLOEXEC), 'w+b') as client:
        os.fchmod(client.fileno(), 0o600)
        client.write(config.encode())
        client.flush()
        client.seek(0)
        result = subprocess.run(
            ['mariadb', f'--defaults-file=/proc/self/fd/{client.fileno()}',
             '--batch', '--skip-column-names', '--connect-timeout=5', '--execute', query],
            pass_fds=(client.fileno(),), capture_output=True, text=True, check=False, timeout=15,
        )
    if result.returncode != 0:
        code = re.search(r'ERROR (\d+)', result.stderr)
        suffix = f' (MariaDB error {code[1]})' if code else ''
        raise RuntimeError(f'MariaDB connection failed{suffix}. Check the credentials, database access and verified TLS.')
    rows = result.stdout.splitlines()
    if len(rows) != 2 or rows[0] != 'utf8mb4_unicode_ci\t0':
        raise RuntimeError('Expected an empty database with utf8mb4_unicode_ci collation.')
    if not rows[1].startswith('Ssl_cipher\t') or not rows[1].partition('\t')[2]:
        raise RuntimeError('MariaDB did not establish TLS.')


def save_config(path, url):
    lines = path.read_text().splitlines()
    lines = [line for line in lines if not re.match(r'^\s*(?:export\s+)?DATABASE_(?:URL|SSL)\s*=', line)]
    with tempfile.NamedTemporaryFile(mode='w', dir=path.parent, delete=False) as pending:
        try:
            pending.write('\n'.join([*lines, f'DATABASE_URL={url}', 'DATABASE_SSL=true', '']))
            pending.flush()
            os.fsync(pending.fileno())
            os.replace(pending.name, path)
        finally:
            Path(pending.name).unlink(missing_ok=True)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--env-file', type=Path, required=True)
    parser.add_argument('--host', required=True)
    parser.add_argument('--port', type=int, default=3306)
    parser.add_argument('--database', required=True)
    parser.add_argument('--user', required=True)
    args = parser.parse_args()
    path = args.env_file
    if not sys.stdin.isatty():
        raise RuntimeError('Run this command from an interactive SSH terminal.')
    if not hasattr(os, 'memfd_create'):
        raise RuntimeError('Linux anonymous memory file support is required.')
    if (not re.fullmatch(r'[A-Za-z0-9.-]+', args.host) or not 1 <= args.port <= 65535
            or any(not re.fullmatch(r'[A-Za-z0-9_-]+', value) for value in (args.database, args.user))):
        raise RuntimeError('Invalid MariaDB connection settings.')
    file = path.lstat()
    directory = path.parent.lstat()
    if (not stat.S_ISREG(file.st_mode) or stat.S_IMODE(file.st_mode) != 0o600 or file.st_uid != os.getuid()
            or not stat.S_ISDIR(directory.st_mode) or directory.st_mode & 0o077 or directory.st_uid != os.getuid()):
        raise RuntimeError('Expected an owned mode-600 env file inside an owned private directory.')
    with warnings.catch_warnings():
        warnings.simplefilter('error', getpass.GetPassWarning)
        password = getpass.getpass('New MariaDB password: ')
    if not password or any(character in password for character in '\r\n\0'):
        raise RuntimeError('Enter a nonempty MariaDB password.')
    verify_database(args.host, args.port, args.database, args.user, password)
    url = f'mysql://{quote(args.user, safe="")}:{quote(password, safe="")}@{args.host}:{args.port}/{args.database}'
    save_config(path, url)
    print('Verified TLS and empty utf8mb4_unicode_ci schema. Saved DATABASE_URL and DATABASE_SSL in the mode-600 env file.')


if __name__ == '__main__':
    try:
        main()
    except RuntimeError as error:
        sys.exit(str(error))
    except (OSError, subprocess.TimeoutExpired, getpass.GetPassWarning, EOFError, KeyboardInterrupt):
        sys.exit('Configuration stopped. Check the terminal, MariaDB client and private env file.')
