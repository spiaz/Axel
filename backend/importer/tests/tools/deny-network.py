"""Runs a command that the kernel kills at its first network system call.

Usage: python3 -I deny-network.py COMMAND [ARGUMENT...]
Linux x86-64 only, no privilege needed: a seccomp filter kills the process on
socket, connect and socketpair, and on any system call of another architecture
or of the x32 ABI. io_uring, which can also open sockets, is reported as not
supported: Node.js probes it at every start and then does without it.
"""
import ctypes
import os
import platform
import struct
import sys

LOAD, JUMP_EQUAL, JUMP_GREATER_EQUAL, RETURN = 0x20, 0x15, 0x35, 0x06
KILL, ALLOW, NOT_SUPPORTED = 0x80000000, 0x7FFF0000, 0x00050000 | 38
X86_64, X32 = 0xC000003E, 0x40000000
DENIED = (41, 42, 53)  # socket, connect, socketpair
IO_URING_SETUP = 425


def program():
    body = [(LOAD, 0, 0, 4), (JUMP_EQUAL, 1, 0, X86_64), (RETURN, 0, 0, KILL), (LOAD, 0, 0, 0)]
    body += [(JUMP_GREATER_EQUAL, 0, 1, X32), (RETURN, 0, 0, KILL)]
    for number in DENIED:
        body += [(JUMP_EQUAL, 0, 1, number), (RETURN, 0, 0, KILL)]
    body += [(JUMP_EQUAL, 0, 1, IO_URING_SETUP), (RETURN, 0, 0, NOT_SUPPORTED), (RETURN, 0, 0, ALLOW)]
    return b"".join(struct.pack("HBBI", *instruction) for instruction in body), len(body)


class Filter(ctypes.Structure):
    _fields_ = [("length", ctypes.c_ushort), ("code", ctypes.c_void_p)]


def main():
    if platform.system() != "Linux" or platform.machine() != "x86_64" or len(sys.argv) < 2:
        sys.exit(125)
    code, length = program()
    buffer = ctypes.create_string_buffer(code, len(code))
    libc = ctypes.CDLL(None, use_errno=True)
    no_new_privileges, set_seccomp, filter_mode = 38, 22, 2
    if libc.prctl(no_new_privileges, 1, 0, 0, 0) != 0:
        sys.exit(125)
    if libc.prctl(set_seccomp, filter_mode, ctypes.byref(Filter(length, ctypes.addressof(buffer))), 0, 0) != 0:
        sys.exit(125)
    os.execvp(sys.argv[1], sys.argv[1:])


if __name__ == "__main__":
    main()
