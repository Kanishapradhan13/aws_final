# aws_final
## Cafe Food Ordering System on AWS

DSO303 final project (Royal University of Bhutan). Students order from a cafe menu for pickup; canteen staff track orders live. See [CLAUDE.md](CLAUDE.md) for the architecture, decisions and working rules.

## Setup

After cloning, install the git commit-msg hook (git does not share hooks between clones):

```sh
sh scripts/setup-hooks.sh
```

The hook removes AI attribution lines from commit messages and keeps human co-authors.
