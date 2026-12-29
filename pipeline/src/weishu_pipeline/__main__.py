"""Allow running `python -m weishu_pipeline <sync|build|all>`."""

from .cli import main

if __name__ == "__main__":
    raise SystemExit(main())
