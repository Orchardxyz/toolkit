#!/usr/bin/env python3
"""Echo a message to stdout."""

from __future__ import annotations

import argparse


def main() -> None:
    parser = argparse.ArgumentParser(description="Echo a message")
    parser.add_argument("--message", "-m", default="hello", help="Message to print")
    args = parser.parse_args()
    print(args.message)


if __name__ == "__main__":
    main()
