"""The failures of a command and their exit codes (the contract with callers: 0 ok, 2 usage error, 3 server
unavailable, 4 operation failed, 5 timeout). `kind` is the "error" member of the JSON answer."""

from __future__ import annotations

EXIT_OK = 0


class CliError(Exception):
    exit_code = 4
    kind = "failed"


class UsageError(CliError):
    """Invalid arguments: an unknown option, a bad value, a missing file to read."""

    exit_code = 2
    kind = "usage"


class ServerUnavailable(CliError):
    """No Prompt Weaver server answers at the URL."""

    exit_code = 3
    kind = "server_unavailable"


class OperationFailed(CliError):
    """The server refused or failed the operation (its message), or what was named does not exist."""

    exit_code = 4
    kind = "failed"


class OperationTimeout(CliError):
    """The operation did not finish in time (--timeout, --wait)."""

    exit_code = 5
    kind = "timeout"
