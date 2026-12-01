Unzip into the folder that contains tools\music-wall (it replaces tracks.json and resolve.py; your resolved.jsonl is NOT touched).
Then, in PowerShell inside tools\music-wall:
  python resolve.py --workers 3
  python resolve.py --retry-review      (optional, retries songs that found no match)
  python resolve.py --build
