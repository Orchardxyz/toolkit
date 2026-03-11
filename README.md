# Toolkit

A personal toolbox of standalone scripts (Python/JS). Each script is an independent, directly executable file with optional shared or local dependencies.

## Layout
```
src/
  python/
    sample-echo/
      main.py
      README.md
  js/
    sample-echo/
      index.js
      README.md
```

## Adding a new script
### Python
1. Create `src/python/<script-name>/main.py` with a shebang (`#!/usr/bin/env python3`).
2. Make it executable: `chmod +x src/python/<script-name>/main.py`.
3. If using shared deps, add them to `pyproject.toml` and run `uv lock`.
4. If using local deps, add `requirements.txt` or `uv.lock` inside the script folder.

### JavaScript
1. Create `src/js/<script-name>/index.js` with a shebang (`#!/usr/bin/env node`).
2. Make it executable: `chmod +x src/js/<script-name>/index.js`.
3. If using shared deps, add them to the root `package.json` and run `pnpm install`.
4. If using local deps, add a `package.json` in the script folder and run `pnpm --dir src/js/<script-name> install`.

## Running scripts
### Python (shared deps)
```
uv run src/python/sample-echo/main.py --message "hello"
```

### Python (local deps)
```
uv run -r src/python/<script-name>/requirements.txt src/python/<script-name>/main.py
```

### JavaScript
```
node src/js/sample-echo/index.js "hello"
```

## Testing
Only medium/high complexity scripts need tests.
- Python: `pytest src/python/<script-name>/tests`
- JS: `vitest run src/js/<script-name>`

## Linting/formatting
- Python: `ruff` + `black` (see `requirements-dev.txt`).
- JS: `biome` (see root `package.json`).
