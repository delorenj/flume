# Actual real-CLI receipts

Each entry is captured from the subprocess, not synthesized. Fixture directories were deleted by test teardown.

```json
[
  {
    "argv": [
      "/home/delorenj/.local/share/mise/installs/node/24.15.0/bin/node",
      "/home/delorenj/code/skillex/dist/cli.js",
      "skill",
      "commands",
      "--path",
      "/home/delorenj/code/33GOD/flume/.worktrees/feat-FLUME-126-generated-hub-commands/skills/agent-fleet-operations",
      "--dry-run",
      "--json"
    ],
    "exit": 0,
    "stdout": {
      "schema": 2,
      "command": "skill commands",
      "ok": true,
      "exit": 0,
      "data": {
        "path": "/home/delorenj/code/33GOD/flume/.worktrees/feat-FLUME-126-generated-hub-commands/skills/agent-fleet-operations/SKILL.md",
        "changed": false,
        "skipped": false
      },
      "findings": []
    },
    "stderr": ""
  },
  {
    "argv": [
      "/home/delorenj/.local/share/mise/installs/node/24.15.0/bin/node",
      "/home/delorenj/code/skillex/dist/cli.js",
      "skill",
      "lint",
      "--path",
      "/home/delorenj/code/33GOD/flume/.worktrees/feat-FLUME-126-generated-hub-commands/skills/agent-fleet-operations",
      "--json"
    ],
    "exit": 3,
    "stdout": {
      "schema": 2,
      "command": "skill lint",
      "ok": false,
      "exit": 3,
      "data": {
        "name": "agent-fleet-operations",
        "path": "/home/delorenj/code/33GOD/flume/.worktrees/feat-FLUME-126-generated-hub-commands/skills/agent-fleet-operations",
        "source": null,
        "checkout": null,
        "lines": 970,
        "files": 9,
        "links": 24
      },
      "findings": [
        {
          "code": "E_HUB_COUNT",
          "severity": "error",
          "message": "/home/delorenj/code/33GOD/flume/.worktrees/feat-FLUME-126-generated-hub-commands/skills holds 3 skills; a repository has exactly one hub.",
          "path": "/home/delorenj/code/33GOD/flume/.worktrees/feat-FLUME-126-generated-hub-commands/skills",
          "name": "agent-fleet-operations",
          "detail": [
            "agent-fleet-operations",
            "hermes-pm-template-maintenance",
            "plane-identity-provisioning"
          ],
          "fix": "Keep one hub per repository and route to components inside it (subskills/<name>/SUBSKILL.md)."
        },
        {
          "code": "W_HUB_SIZE",
          "severity": "warning",
          "message": "SKILL.md has 970 lines; the lint budget is 500 (target 200).",
          "path": "/home/delorenj/code/33GOD/flume/.worktrees/feat-FLUME-126-generated-hub-commands/skills/agent-fleet-operations/SKILL.md",
          "name": "agent-fleet-operations",
          "fix": "Move facts that need more than a route row into references/ and route to them."
        },
        {
          "code": "E_HUB_FRONTMATTER",
          "severity": "error",
          "message": "SKILL.md frontmatter is incomplete or invalid.",
          "path": "/home/delorenj/code/33GOD/flume/.worktrees/feat-FLUME-126-generated-hub-commands/skills/agent-fleet-operations/SKILL.md",
          "name": "agent-fleet-operations",
          "detail": [
            "description has 1147 characters; the limit is 1024"
          ],
          "fix": "Give the hub a canonical name (at most 64 characters) and a description of at most 1024 characters."
        },
        {
          "code": "W_HUB_PROVENANCE",
          "severity": "warning",
          "message": "A repo-owned skill carries a .source.yaml; its provenance is the repository itself.",
          "path": "/home/delorenj/code/33GOD/flume/.worktrees/feat-FLUME-126-generated-hub-commands/skills/agent-fleet-operations/.source.yaml",
          "name": "agent-fleet-operations",
          "fix": "Delete the stale provenance receipt from the hub."
        }
      ]
    },
    "stderr": ""
  },
  {
    "argv": [
      "/home/delorenj/.local/share/mise/installs/node/24.15.0/bin/node",
      "/home/delorenj/code/skillex/dist/cli.js",
      "skill",
      "commands",
      "--path",
      "/home/delorenj/.hermes/profiles/flume-pm/cache/scratch/flume-126-lNqLvX/skills/toy",
      "--dry-run",
      "--json"
    ],
    "exit": 0,
    "stdout": {
      "schema": 2,
      "command": "skill commands",
      "ok": true,
      "exit": 0,
      "data": {
        "path": "/home/delorenj/.hermes/profiles/flume-pm/cache/scratch/flume-126-lNqLvX/skills/toy/SKILL.md",
        "changed": true,
        "skipped": false
      },
      "findings": []
    },
    "stderr": ""
  },
  {
    "argv": [
      "/home/delorenj/.local/share/mise/installs/node/24.15.0/bin/node",
      "/home/delorenj/code/skillex/dist/cli.js",
      "skill",
      "commands",
      "--path",
      "/home/delorenj/.hermes/profiles/flume-pm/cache/scratch/flume-126-lNqLvX/skills/toy",
      "--json"
    ],
    "exit": 0,
    "stdout": {
      "schema": 2,
      "command": "skill commands",
      "ok": true,
      "exit": 0,
      "data": {
        "path": "/home/delorenj/.hermes/profiles/flume-pm/cache/scratch/flume-126-lNqLvX/skills/toy/SKILL.md",
        "changed": true,
        "skipped": false
      },
      "findings": []
    },
    "stderr": ""
  },
  {
    "argv": [
      "/home/delorenj/.local/share/mise/installs/node/24.15.0/bin/node",
      "/home/delorenj/code/skillex/dist/cli.js",
      "skill",
      "commands",
      "--path",
      "/home/delorenj/.hermes/profiles/flume-pm/cache/scratch/flume-126-lNqLvX/skills/toy",
      "--json"
    ],
    "exit": 0,
    "stdout": {
      "schema": 2,
      "command": "skill commands",
      "ok": true,
      "exit": 0,
      "data": {
        "path": "/home/delorenj/.hermes/profiles/flume-pm/cache/scratch/flume-126-lNqLvX/skills/toy/SKILL.md",
        "changed": false,
        "skipped": false
      },
      "findings": []
    },
    "stderr": ""
  },
  {
    "argv": [
      "/home/delorenj/.local/share/mise/installs/node/24.15.0/bin/node",
      "/home/delorenj/code/skillex/dist/cli.js",
      "skill",
      "lint",
      "--path",
      "/home/delorenj/.hermes/profiles/flume-pm/cache/scratch/flume-126-lNqLvX/skills/toy",
      "--json"
    ],
    "exit": 0,
    "stdout": {
      "schema": 2,
      "command": "skill lint",
      "ok": true,
      "exit": 0,
      "data": {
        "name": "toy",
        "path": "/home/delorenj/.hermes/profiles/flume-pm/cache/scratch/flume-126-lNqLvX/skills/toy",
        "source": null,
        "checkout": null,
        "lines": 10,
        "files": 1,
        "links": 0
      },
      "findings": []
    },
    "stderr": ""
  },
  {
    "argv": [
      "/home/delorenj/.local/share/mise/installs/node/24.15.0/bin/node",
      "/home/delorenj/code/skillex/dist/cli.js",
      "skill",
      "commands",
      "--path",
      "/home/delorenj/.hermes/profiles/flume-pm/cache/scratch/flume-126-WyaQO5/skills/toy",
      "--json"
    ],
    "exit": 0,
    "stdout": {
      "schema": 2,
      "command": "skill commands",
      "ok": true,
      "exit": 0,
      "data": {
        "path": "/home/delorenj/.hermes/profiles/flume-pm/cache/scratch/flume-126-WyaQO5/skills/toy/SKILL.md",
        "changed": true,
        "skipped": false
      },
      "findings": []
    },
    "stderr": ""
  },
  {
    "argv": [
      "/home/delorenj/.local/share/mise/installs/node/24.15.0/bin/node",
      "/home/delorenj/code/skillex/dist/cli.js",
      "skill",
      "lint",
      "--path",
      "/home/delorenj/.hermes/profiles/flume-pm/cache/scratch/flume-126-WyaQO5/skills/toy",
      "--json"
    ],
    "exit": 6,
    "stdout": {
      "schema": 2,
      "command": "skill lint",
      "ok": false,
      "exit": 6,
      "data": {
        "name": "toy",
        "path": "/home/delorenj/.hermes/profiles/flume-pm/cache/scratch/flume-126-WyaQO5/skills/toy",
        "source": null,
        "checkout": null,
        "lines": 10,
        "files": 1,
        "links": 0
      },
      "findings": [
        {
          "code": "W_HUB_COMMANDS_DRIFT",
          "severity": "warning",
          "message": "The generated command block differs from usage.kdl.",
          "path": "/home/delorenj/.hermes/profiles/flume-pm/cache/scratch/flume-126-WyaQO5/skills/toy/SKILL.md",
          "name": "toy",
          "fix": "Run skillex skill commands <name> (or --path <hub>) to regenerate it."
        }
      ]
    },
    "stderr": ""
  },
  {
    "argv": [
      "/home/delorenj/.local/share/mise/installs/node/24.15.0/bin/node",
      "/home/delorenj/code/skillex/dist/cli.js",
      "skill",
      "commands",
      "--path",
      "/home/delorenj/.hermes/profiles/flume-pm/cache/scratch/flume-126-WyaQO5/skills/toy",
      "--json"
    ],
    "exit": 0,
    "stdout": {
      "schema": 2,
      "command": "skill commands",
      "ok": true,
      "exit": 0,
      "data": {
        "path": "/home/delorenj/.hermes/profiles/flume-pm/cache/scratch/flume-126-WyaQO5/skills/toy/SKILL.md",
        "changed": true,
        "skipped": false
      },
      "findings": []
    },
    "stderr": ""
  },
  {
    "argv": [
      "/home/delorenj/.local/share/mise/installs/node/24.15.0/bin/node",
      "/home/delorenj/code/skillex/dist/cli.js",
      "skill",
      "lint",
      "--path",
      "/home/delorenj/.hermes/profiles/flume-pm/cache/scratch/flume-126-WyaQO5/skills/toy",
      "--json"
    ],
    "exit": 0,
    "stdout": {
      "schema": 2,
      "command": "skill lint",
      "ok": true,
      "exit": 0,
      "data": {
        "name": "toy",
        "path": "/home/delorenj/.hermes/profiles/flume-pm/cache/scratch/flume-126-WyaQO5/skills/toy",
        "source": null,
        "checkout": null,
        "lines": 10,
        "files": 1,
        "links": 0
      },
      "findings": []
    },
    "stderr": ""
  },
  {
    "argv": [
      "/home/delorenj/.local/share/mise/installs/node/24.15.0/bin/node",
      "/home/delorenj/code/skillex/dist/cli.js",
      "skill",
      "lint",
      "--path",
      "/home/delorenj/.hermes/profiles/flume-pm/cache/scratch/flume-126-WyaQO5/skills/toy",
      "--json"
    ],
    "exit": 3,
    "stdout": {
      "schema": 2,
      "command": "skill lint",
      "ok": false,
      "exit": 3,
      "data": {
        "name": "toy",
        "path": "/home/delorenj/.hermes/profiles/flume-pm/cache/scratch/flume-126-WyaQO5/skills/toy",
        "source": null,
        "checkout": null,
        "lines": 12,
        "files": 1,
        "links": 1
      },
      "findings": [
        {
          "code": "E_HUB_REFERENCE_MISSING",
          "severity": "error",
          "message": "A relative link does not resolve to a file in the hub.",
          "path": "/home/delorenj/.hermes/profiles/flume-pm/cache/scratch/flume-126-WyaQO5/skills/toy/SKILL.md",
          "name": "toy",
          "detail": [
            "line 12",
            "target references/absent.md"
          ],
          "fix": "Correct the link or restore the file it routes to."
        },
        {
          "code": "W_HUB_COMMANDS_DRIFT",
          "severity": "warning",
          "message": "The generated command block differs from usage.kdl.",
          "path": "/home/delorenj/.hermes/profiles/flume-pm/cache/scratch/flume-126-WyaQO5/skills/toy/SKILL.md",
          "name": "toy",
          "fix": "Run skillex skill commands <name> (or --path <hub>) to regenerate it."
        }
      ]
    },
    "stderr": ""
  },
  {
    "argv": [
      "/home/delorenj/.local/share/mise/installs/node/24.15.0/bin/node",
      "/home/delorenj/code/skillex/dist/cli.js",
      "skill",
      "commands",
      "--path",
      "/home/delorenj/.hermes/profiles/flume-pm/cache/scratch/flume-126-WyaQO5/skills/toy",
      "--json"
    ],
    "exit": 0,
    "stdout": {
      "schema": 2,
      "command": "skill commands",
      "ok": true,
      "exit": 0,
      "data": {
        "path": "/home/delorenj/.hermes/profiles/flume-pm/cache/scratch/flume-126-WyaQO5/skills/toy/SKILL.md",
        "changed": true,
        "skipped": false
      },
      "findings": []
    },
    "stderr": ""
  },
  {
    "argv": [
      "/home/delorenj/.local/share/mise/installs/node/24.15.0/bin/node",
      "/home/delorenj/code/skillex/dist/cli.js",
      "skill",
      "lint",
      "--path",
      "/home/delorenj/.hermes/profiles/flume-pm/cache/scratch/flume-126-WyaQO5/skills/toy",
      "--json"
    ],
    "exit": 3,
    "stdout": {
      "schema": 2,
      "command": "skill lint",
      "ok": false,
      "exit": 3,
      "data": {
        "name": "toy",
        "path": "/home/delorenj/.hermes/profiles/flume-pm/cache/scratch/flume-126-WyaQO5/skills/toy",
        "source": null,
        "checkout": null,
        "lines": 12,
        "files": 1,
        "links": 1
      },
      "findings": [
        {
          "code": "E_HUB_REFERENCE_MISSING",
          "severity": "error",
          "message": "A relative link does not resolve to a file in the hub.",
          "path": "/home/delorenj/.hermes/profiles/flume-pm/cache/scratch/flume-126-WyaQO5/skills/toy/SKILL.md",
          "name": "toy",
          "detail": [
            "line 12",
            "target references/absent.md"
          ],
          "fix": "Correct the link or restore the file it routes to."
        }
      ]
    },
    "stderr": ""
  },
  {
    "argv": [
      "/home/delorenj/.local/share/mise/installs/node/24.15.0/bin/node",
      "/home/delorenj/code/skillex/dist/cli.js",
      "skill",
      "commands",
      "--path",
      "/home/delorenj/.hermes/profiles/flume-pm/cache/scratch/flume-126-2weHpi/skills/toy",
      "--json"
    ],
    "exit": 0,
    "stdout": {
      "schema": 2,
      "command": "skill commands",
      "ok": true,
      "exit": 0,
      "data": {
        "path": "/home/delorenj/.hermes/profiles/flume-pm/cache/scratch/flume-126-2weHpi/skills/toy/SKILL.md",
        "changed": false,
        "skipped": true
      },
      "findings": [
        {
          "code": "I_HUB_COMMANDS_SPEC_MISSING",
          "severity": "info",
          "message": "No usage.kdl; command generation skipped.",
          "path": "/home/delorenj/.hermes/profiles/flume-pm/cache/scratch/flume-126-2weHpi/skills/toy/usage.kdl",
          "fix": "Add a valid usage.kdl to opt in."
        }
      ]
    },
    "stderr": ""
  },
  {
    "argv": [
      "/home/delorenj/.local/share/mise/installs/node/24.15.0/bin/node",
      "/home/delorenj/code/skillex/dist/cli.js",
      "skill",
      "commands",
      "--path",
      "/home/delorenj/.hermes/profiles/flume-pm/cache/scratch/flume-126-2weHpi/skills/toy",
      "--dry-run",
      "--json"
    ],
    "exit": 0,
    "stdout": {
      "schema": 2,
      "command": "skill commands",
      "ok": true,
      "exit": 0,
      "data": {
        "path": "/home/delorenj/.hermes/profiles/flume-pm/cache/scratch/flume-126-2weHpi/skills/toy/SKILL.md",
        "changed": false,
        "skipped": true
      },
      "findings": [
        {
          "code": "I_HUB_COMMANDS_SPEC_MISSING",
          "severity": "info",
          "message": "No usage.kdl; command generation skipped.",
          "path": "/home/delorenj/.hermes/profiles/flume-pm/cache/scratch/flume-126-2weHpi/skills/toy/usage.kdl",
          "fix": "Add a valid usage.kdl to opt in."
        }
      ]
    },
    "stderr": ""
  },
  {
    "argv": [
      "/home/delorenj/.local/share/mise/installs/node/24.15.0/bin/node",
      "/home/delorenj/code/skillex/dist/cli.js",
      "skill",
      "commands",
      "--path",
      "/home/delorenj/.hermes/profiles/flume-pm/cache/scratch/flume-126-2weHpi/skills/toy",
      "--json"
    ],
    "exit": 3,
    "stdout": {
      "schema": 2,
      "command": "skill commands",
      "ok": false,
      "exit": 3,
      "data": {
        "path": "/home/delorenj/.hermes/profiles/flume-pm/cache/scratch/flume-126-2weHpi/skills/toy/SKILL.md",
        "changed": false,
        "skipped": false
      },
      "findings": [
        {
          "code": "E_HUB_COMMANDS_SPEC_INVALID",
          "severity": "error",
          "message": "Cannot render usage.kdl: Cannot parse usage spec /home/delorenj/.hermes/profiles/flume-pm/cache/scratch/flume-126-2weHpi/skills/toy/usage.kdl: Command failed: usage lint -W /home/delorenj/.hermes/profiles/flume-pm/cache/scratch/flume-126-2weHpi/skills/toy/usage.kdl\n  \u00d7 No closing '}' for child block\n   \u256d\u2500[/home/delorenj/.hermes/profiles/flume-pm/cache/scratch/flume-126-2weHpi/skills/toy/usage.kdl:2:14]\n 2 \u2502 cmd \"broken\" {\n   \u00b7              \u2500\u252c\n   \u00b7               \u2570\u2500\u2500 not closed\n   \u2570\u2500\u2500\u2500\u2500\n\n  \u00d7 Closing '}' was not found after nodes\n   \u256d\u2500[/home/delorenj/.hermes/profiles/flume-pm/cache/scratch/flume-126-2weHpi/skills/toy/usage.kdl:2:15]\n 2 \u2502 cmd \"broken\" {\n   \u00b7               \u2500\u252c\n   \u00b7                \u2570\u2500\u2500 not closed\n   \u2570\u2500\u2500\u2500\u2500\n",
          "path": "/home/delorenj/.hermes/profiles/flume-pm/cache/scratch/flume-126-2weHpi/skills/toy/usage.kdl",
          "fix": "Correct the usage spec with `usage lint -W` before regenerating."
        }
      ]
    },
    "stderr": ""
  },
  {
    "argv": [
      "/home/delorenj/.local/share/mise/installs/node/24.15.0/bin/node",
      "/home/delorenj/code/skillex/dist/cli.js",
      "skill",
      "commands",
      "--path",
      "/home/delorenj/.hermes/profiles/flume-pm/cache/scratch/flume-126-2weHpi/skills/toy",
      "--dry-run",
      "--json"
    ],
    "exit": 3,
    "stdout": {
      "schema": 2,
      "command": "skill commands",
      "ok": false,
      "exit": 3,
      "data": {
        "path": "/home/delorenj/.hermes/profiles/flume-pm/cache/scratch/flume-126-2weHpi/skills/toy/SKILL.md",
        "changed": false,
        "skipped": false
      },
      "findings": [
        {
          "code": "E_HUB_COMMANDS_SPEC_INVALID",
          "severity": "error",
          "message": "Cannot render usage.kdl: Cannot parse usage spec /home/delorenj/.hermes/profiles/flume-pm/cache/scratch/flume-126-2weHpi/skills/toy/usage.kdl: Command failed: usage lint -W /home/delorenj/.hermes/profiles/flume-pm/cache/scratch/flume-126-2weHpi/skills/toy/usage.kdl\n  \u00d7 No closing '}' for child block\n   \u256d\u2500[/home/delorenj/.hermes/profiles/flume-pm/cache/scratch/flume-126-2weHpi/skills/toy/usage.kdl:2:14]\n 2 \u2502 cmd \"broken\" {\n   \u00b7              \u2500\u252c\n   \u00b7               \u2570\u2500\u2500 not closed\n   \u2570\u2500\u2500\u2500\u2500\n\n  \u00d7 Closing '}' was not found after nodes\n   \u256d\u2500[/home/delorenj/.hermes/profiles/flume-pm/cache/scratch/flume-126-2weHpi/skills/toy/usage.kdl:2:15]\n 2 \u2502 cmd \"broken\" {\n   \u00b7               \u2500\u252c\n   \u00b7                \u2570\u2500\u2500 not closed\n   \u2570\u2500\u2500\u2500\u2500\n",
          "path": "/home/delorenj/.hermes/profiles/flume-pm/cache/scratch/flume-126-2weHpi/skills/toy/usage.kdl",
          "fix": "Correct the usage spec with `usage lint -W` before regenerating."
        }
      ]
    },
    "stderr": ""
  },
  {
    "argv": [
      "/home/delorenj/.local/share/mise/installs/node/24.15.0/bin/node",
      "/home/delorenj/code/skillex/dist/cli.js",
      "skill",
      "commands",
      "--path",
      "/home/delorenj/.hermes/profiles/flume-pm/cache/scratch/flume-126-2weHpi/skills/toy",
      "--json"
    ],
    "exit": 3,
    "stdout": {
      "schema": 2,
      "command": "skill commands",
      "ok": false,
      "exit": 3,
      "data": {
        "path": "/home/delorenj/.hermes/profiles/flume-pm/cache/scratch/flume-126-2weHpi/skills/toy/SKILL.md",
        "changed": false,
        "skipped": false
      },
      "findings": [
        {
          "code": "E_HUB_COMMANDS_SPEC_INVALID",
          "severity": "error",
          "message": "Cannot render usage.kdl: Cannot parse usage spec /home/delorenj/.hermes/profiles/flume-pm/cache/scratch/flume-126-2weHpi/skills/toy/usage.kdl: Command failed: usage lint -W /home/delorenj/.hermes/profiles/flume-pm/cache/scratch/flume-126-2weHpi/skills/toy/usage.kdl\n  usage::file\n\nPermission denied (os error 13)\nFile: /home/delorenj/.hermes/profiles/flume-pm/cache/scratch/flume-126-2weHpi/skills/toy/usage.kdl\n",
          "path": "/home/delorenj/.hermes/profiles/flume-pm/cache/scratch/flume-126-2weHpi/skills/toy/usage.kdl",
          "fix": "Correct the usage spec with `usage lint -W` before regenerating."
        }
      ]
    },
    "stderr": ""
  },
  {
    "argv": [
      "/home/delorenj/.local/share/mise/installs/node/24.15.0/bin/node",
      "/home/delorenj/code/skillex/dist/cli.js",
      "skill",
      "commands",
      "--path",
      "/home/delorenj/.hermes/profiles/flume-pm/cache/scratch/flume-126-2weHpi/skills/toy",
      "--dry-run",
      "--json"
    ],
    "exit": 3,
    "stdout": {
      "schema": 2,
      "command": "skill commands",
      "ok": false,
      "exit": 3,
      "data": {
        "path": "/home/delorenj/.hermes/profiles/flume-pm/cache/scratch/flume-126-2weHpi/skills/toy/SKILL.md",
        "changed": false,
        "skipped": false
      },
      "findings": [
        {
          "code": "E_HUB_COMMANDS_SPEC_INVALID",
          "severity": "error",
          "message": "Cannot render usage.kdl: Cannot parse usage spec /home/delorenj/.hermes/profiles/flume-pm/cache/scratch/flume-126-2weHpi/skills/toy/usage.kdl: Command failed: usage lint -W /home/delorenj/.hermes/profiles/flume-pm/cache/scratch/flume-126-2weHpi/skills/toy/usage.kdl\n  usage::file\n\nPermission denied (os error 13)\nFile: /home/delorenj/.hermes/profiles/flume-pm/cache/scratch/flume-126-2weHpi/skills/toy/usage.kdl\n",
          "path": "/home/delorenj/.hermes/profiles/flume-pm/cache/scratch/flume-126-2weHpi/skills/toy/usage.kdl",
          "fix": "Correct the usage spec with `usage lint -W` before regenerating."
        }
      ]
    },
    "stderr": ""
  },
  {
    "argv": [
      "/home/delorenj/.local/share/mise/installs/node/24.15.0/bin/node",
      "/home/delorenj/code/skillex/dist/cli.js",
      "skill",
      "commands",
      "--path",
      "/home/delorenj/.hermes/profiles/flume-pm/cache/scratch/flume-126-cxKAub/skills/toy",
      "--json"
    ],
    "exit": 3,
    "stdout": {
      "schema": 2,
      "command": "skill commands",
      "ok": false,
      "exit": 3,
      "data": {
        "path": "/home/delorenj/.hermes/profiles/flume-pm/cache/scratch/flume-126-cxKAub/skills/toy/SKILL.md",
        "changed": false,
        "skipped": false
      },
      "findings": [
        {
          "code": "E_HUB_COMMANDS_MARKERS",
          "severity": "error",
          "message": "Expected exactly one ordered command marker pair; hub unchanged.",
          "path": "/home/delorenj/.hermes/profiles/flume-pm/cache/scratch/flume-126-cxKAub/skills/toy/SKILL.md",
          "fix": "Put <!-- skillex:commands:start --> and <!-- skillex:commands:end --> once in SKILL.md, in that order."
        }
      ]
    },
    "stderr": ""
  },
  {
    "argv": [
      "/home/delorenj/.local/share/mise/installs/node/24.15.0/bin/node",
      "/home/delorenj/code/skillex/dist/cli.js",
      "skill",
      "commands",
      "--path",
      "/home/delorenj/.hermes/profiles/flume-pm/cache/scratch/flume-126-cxKAub/skills/toy",
      "--dry-run",
      "--json"
    ],
    "exit": 3,
    "stdout": {
      "schema": 2,
      "command": "skill commands",
      "ok": false,
      "exit": 3,
      "data": {
        "path": "/home/delorenj/.hermes/profiles/flume-pm/cache/scratch/flume-126-cxKAub/skills/toy/SKILL.md",
        "changed": false,
        "skipped": false
      },
      "findings": [
        {
          "code": "E_HUB_COMMANDS_MARKERS",
          "severity": "error",
          "message": "Expected exactly one ordered command marker pair; hub unchanged.",
          "path": "/home/delorenj/.hermes/profiles/flume-pm/cache/scratch/flume-126-cxKAub/skills/toy/SKILL.md",
          "fix": "Put <!-- skillex:commands:start --> and <!-- skillex:commands:end --> once in SKILL.md, in that order."
        }
      ]
    },
    "stderr": ""
  },
  {
    "argv": [
      "/home/delorenj/.local/share/mise/installs/node/24.15.0/bin/node",
      "/home/delorenj/code/skillex/dist/cli.js",
      "skill",
      "commands",
      "--path",
      "/home/delorenj/.hermes/profiles/flume-pm/cache/scratch/flume-126-k5ZTlQ/skills/toy",
      "--json"
    ],
    "exit": 3,
    "stdout": {
      "schema": 2,
      "command": "skill commands",
      "ok": false,
      "exit": 3,
      "data": {
        "path": "/home/delorenj/.hermes/profiles/flume-pm/cache/scratch/flume-126-k5ZTlQ/skills/toy/SKILL.md",
        "changed": false,
        "skipped": false
      },
      "findings": [
        {
          "code": "E_HUB_COMMANDS_MARKERS",
          "severity": "error",
          "message": "Expected exactly one ordered command marker pair; hub unchanged.",
          "path": "/home/delorenj/.hermes/profiles/flume-pm/cache/scratch/flume-126-k5ZTlQ/skills/toy/SKILL.md",
          "fix": "Put <!-- skillex:commands:start --> and <!-- skillex:commands:end --> once in SKILL.md, in that order."
        }
      ]
    },
    "stderr": ""
  },
  {
    "argv": [
      "/home/delorenj/.local/share/mise/installs/node/24.15.0/bin/node",
      "/home/delorenj/code/skillex/dist/cli.js",
      "skill",
      "commands",
      "--path",
      "/home/delorenj/.hermes/profiles/flume-pm/cache/scratch/flume-126-k5ZTlQ/skills/toy",
      "--dry-run",
      "--json"
    ],
    "exit": 3,
    "stdout": {
      "schema": 2,
      "command": "skill commands",
      "ok": false,
      "exit": 3,
      "data": {
        "path": "/home/delorenj/.hermes/profiles/flume-pm/cache/scratch/flume-126-k5ZTlQ/skills/toy/SKILL.md",
        "changed": false,
        "skipped": false
      },
      "findings": [
        {
          "code": "E_HUB_COMMANDS_MARKERS",
          "severity": "error",
          "message": "Expected exactly one ordered command marker pair; hub unchanged.",
          "path": "/home/delorenj/.hermes/profiles/flume-pm/cache/scratch/flume-126-k5ZTlQ/skills/toy/SKILL.md",
          "fix": "Put <!-- skillex:commands:start --> and <!-- skillex:commands:end --> once in SKILL.md, in that order."
        }
      ]
    },
    "stderr": ""
  },
  {
    "argv": [
      "/home/delorenj/.local/share/mise/installs/node/24.15.0/bin/node",
      "/home/delorenj/code/skillex/dist/cli.js",
      "skill",
      "commands",
      "--path",
      "/home/delorenj/.hermes/profiles/flume-pm/cache/scratch/flume-126-8LeQzE/skills/toy",
      "--json"
    ],
    "exit": 3,
    "stdout": {
      "schema": 2,
      "command": "skill commands",
      "ok": false,
      "exit": 3,
      "data": {
        "path": "/home/delorenj/.hermes/profiles/flume-pm/cache/scratch/flume-126-8LeQzE/skills/toy/SKILL.md",
        "changed": false,
        "skipped": false
      },
      "findings": [
        {
          "code": "E_HUB_COMMANDS_MARKERS",
          "severity": "error",
          "message": "Expected exactly one ordered command marker pair; hub unchanged.",
          "path": "/home/delorenj/.hermes/profiles/flume-pm/cache/scratch/flume-126-8LeQzE/skills/toy/SKILL.md",
          "fix": "Put <!-- skillex:commands:start --> and <!-- skillex:commands:end --> once in SKILL.md, in that order."
        }
      ]
    },
    "stderr": ""
  },
  {
    "argv": [
      "/home/delorenj/.local/share/mise/installs/node/24.15.0/bin/node",
      "/home/delorenj/code/skillex/dist/cli.js",
      "skill",
      "commands",
      "--path",
      "/home/delorenj/.hermes/profiles/flume-pm/cache/scratch/flume-126-8LeQzE/skills/toy",
      "--dry-run",
      "--json"
    ],
    "exit": 3,
    "stdout": {
      "schema": 2,
      "command": "skill commands",
      "ok": false,
      "exit": 3,
      "data": {
        "path": "/home/delorenj/.hermes/profiles/flume-pm/cache/scratch/flume-126-8LeQzE/skills/toy/SKILL.md",
        "changed": false,
        "skipped": false
      },
      "findings": [
        {
          "code": "E_HUB_COMMANDS_MARKERS",
          "severity": "error",
          "message": "Expected exactly one ordered command marker pair; hub unchanged.",
          "path": "/home/delorenj/.hermes/profiles/flume-pm/cache/scratch/flume-126-8LeQzE/skills/toy/SKILL.md",
          "fix": "Put <!-- skillex:commands:start --> and <!-- skillex:commands:end --> once in SKILL.md, in that order."
        }
      ]
    },
    "stderr": ""
  },
  {
    "argv": [
      "/home/delorenj/.local/share/mise/installs/node/24.15.0/bin/node",
      "/home/delorenj/code/skillex/dist/cli.js",
      "skill",
      "commands",
      "--path",
      "/home/delorenj/.hermes/profiles/flume-pm/cache/scratch/flume-126-K65IWI/skills/toy",
      "--json"
    ],
    "exit": 3,
    "stdout": {
      "schema": 2,
      "command": "skill commands",
      "ok": false,
      "exit": 3,
      "data": {
        "path": "/home/delorenj/.hermes/profiles/flume-pm/cache/scratch/flume-126-K65IWI/skills/toy/SKILL.md",
        "changed": false,
        "skipped": false
      },
      "findings": [
        {
          "code": "E_HUB_COMMANDS_MARKERS",
          "severity": "error",
          "message": "Expected exactly one ordered command marker pair; hub unchanged.",
          "path": "/home/delorenj/.hermes/profiles/flume-pm/cache/scratch/flume-126-K65IWI/skills/toy/SKILL.md",
          "fix": "Put <!-- skillex:commands:start --> and <!-- skillex:commands:end --> once in SKILL.md, in that order."
        }
      ]
    },
    "stderr": ""
  },
  {
    "argv": [
      "/home/delorenj/.local/share/mise/installs/node/24.15.0/bin/node",
      "/home/delorenj/code/skillex/dist/cli.js",
      "skill",
      "commands",
      "--path",
      "/home/delorenj/.hermes/profiles/flume-pm/cache/scratch/flume-126-K65IWI/skills/toy",
      "--dry-run",
      "--json"
    ],
    "exit": 3,
    "stdout": {
      "schema": 2,
      "command": "skill commands",
      "ok": false,
      "exit": 3,
      "data": {
        "path": "/home/delorenj/.hermes/profiles/flume-pm/cache/scratch/flume-126-K65IWI/skills/toy/SKILL.md",
        "changed": false,
        "skipped": false
      },
      "findings": [
        {
          "code": "E_HUB_COMMANDS_MARKERS",
          "severity": "error",
          "message": "Expected exactly one ordered command marker pair; hub unchanged.",
          "path": "/home/delorenj/.hermes/profiles/flume-pm/cache/scratch/flume-126-K65IWI/skills/toy/SKILL.md",
          "fix": "Put <!-- skillex:commands:start --> and <!-- skillex:commands:end --> once in SKILL.md, in that order."
        }
      ]
    },
    "stderr": ""
  },
  {
    "argv": [
      "/home/delorenj/.local/share/mise/installs/node/24.15.0/bin/node",
      "/home/delorenj/code/skillex/dist/cli.js",
      "skill",
      "commands",
      "--path",
      "/home/delorenj/.hermes/profiles/flume-pm/cache/scratch/flume-126-C2VQ2c/skills/toy",
      "--json"
    ],
    "exit": 3,
    "stdout": {
      "schema": 2,
      "command": "skill commands",
      "ok": false,
      "exit": 3,
      "data": {
        "path": "/home/delorenj/.hermes/profiles/flume-pm/cache/scratch/flume-126-C2VQ2c/skills/toy/SKILL.md",
        "changed": false,
        "skipped": false
      },
      "findings": [
        {
          "code": "E_HUB_COMMANDS_MARKERS",
          "severity": "error",
          "message": "Expected exactly one ordered command marker pair; hub unchanged.",
          "path": "/home/delorenj/.hermes/profiles/flume-pm/cache/scratch/flume-126-C2VQ2c/skills/toy/SKILL.md",
          "fix": "Put <!-- skillex:commands:start --> and <!-- skillex:commands:end --> once in SKILL.md, in that order."
        }
      ]
    },
    "stderr": ""
  },
  {
    "argv": [
      "/home/delorenj/.local/share/mise/installs/node/24.15.0/bin/node",
      "/home/delorenj/code/skillex/dist/cli.js",
      "skill",
      "commands",
      "--path",
      "/home/delorenj/.hermes/profiles/flume-pm/cache/scratch/flume-126-C2VQ2c/skills/toy",
      "--dry-run",
      "--json"
    ],
    "exit": 3,
    "stdout": {
      "schema": 2,
      "command": "skill commands",
      "ok": false,
      "exit": 3,
      "data": {
        "path": "/home/delorenj/.hermes/profiles/flume-pm/cache/scratch/flume-126-C2VQ2c/skills/toy/SKILL.md",
        "changed": false,
        "skipped": false
      },
      "findings": [
        {
          "code": "E_HUB_COMMANDS_MARKERS",
          "severity": "error",
          "message": "Expected exactly one ordered command marker pair; hub unchanged.",
          "path": "/home/delorenj/.hermes/profiles/flume-pm/cache/scratch/flume-126-C2VQ2c/skills/toy/SKILL.md",
          "fix": "Put <!-- skillex:commands:start --> and <!-- skillex:commands:end --> once in SKILL.md, in that order."
        }
      ]
    },
    "stderr": ""
  },
  {
    "argv": [
      "/home/delorenj/.local/share/mise/installs/node/24.15.0/bin/node",
      "/home/delorenj/code/skillex/dist/cli.js",
      "skill",
      "commands",
      "--path",
      "/home/delorenj/.hermes/profiles/flume-pm/cache/scratch/flume-126-ZeWHyD/skills/toy",
      "--json"
    ],
    "exit": 3,
    "stdout": {
      "schema": 2,
      "command": "skill commands",
      "ok": false,
      "exit": 3,
      "data": {
        "path": "/home/delorenj/.hermes/profiles/flume-pm/cache/scratch/flume-126-ZeWHyD/skills/toy/SKILL.md",
        "changed": false,
        "skipped": false
      },
      "findings": [
        {
          "code": "E_HUB_COMMANDS_MARKERS",
          "severity": "error",
          "message": "Expected exactly one ordered command marker pair; hub unchanged.",
          "path": "/home/delorenj/.hermes/profiles/flume-pm/cache/scratch/flume-126-ZeWHyD/skills/toy/SKILL.md",
          "fix": "Put <!-- skillex:commands:start --> and <!-- skillex:commands:end --> once in SKILL.md, in that order."
        }
      ]
    },
    "stderr": ""
  },
  {
    "argv": [
      "/home/delorenj/.local/share/mise/installs/node/24.15.0/bin/node",
      "/home/delorenj/code/skillex/dist/cli.js",
      "skill",
      "commands",
      "--path",
      "/home/delorenj/.hermes/profiles/flume-pm/cache/scratch/flume-126-ZeWHyD/skills/toy",
      "--dry-run",
      "--json"
    ],
    "exit": 3,
    "stdout": {
      "schema": 2,
      "command": "skill commands",
      "ok": false,
      "exit": 3,
      "data": {
        "path": "/home/delorenj/.hermes/profiles/flume-pm/cache/scratch/flume-126-ZeWHyD/skills/toy/SKILL.md",
        "changed": false,
        "skipped": false
      },
      "findings": [
        {
          "code": "E_HUB_COMMANDS_MARKERS",
          "severity": "error",
          "message": "Expected exactly one ordered command marker pair; hub unchanged.",
          "path": "/home/delorenj/.hermes/profiles/flume-pm/cache/scratch/flume-126-ZeWHyD/skills/toy/SKILL.md",
          "fix": "Put <!-- skillex:commands:start --> and <!-- skillex:commands:end --> once in SKILL.md, in that order."
        }
      ]
    },
    "stderr": ""
  },
  {
    "argv": [
      "/home/delorenj/.local/share/mise/installs/node/24.15.0/bin/node",
      "/home/delorenj/code/skillex/dist/cli.js",
      "skill",
      "commands",
      "--path",
      "/home/delorenj/.hermes/profiles/flume-pm/cache/scratch/flume-126-ers9yc/alias",
      "--json"
    ],
    "exit": 3,
    "stdout": {
      "schema": 2,
      "command": "skill commands",
      "ok": false,
      "exit": 3,
      "data": null,
      "findings": [
        {
          "code": "E_HUB_COMMANDS_IO",
          "severity": "error",
          "message": "Hub path component is not a real directory: /home/delorenj/.hermes/profiles/flume-pm/cache/scratch/flume-126-ers9yc/alias",
          "path": "/home/delorenj/.hermes/profiles/flume-pm/cache/scratch/flume-126-ers9yc/alias",
          "fix": "Check the hub and retry."
        }
      ]
    },
    "stderr": ""
  },
  {
    "argv": [
      "/home/delorenj/.local/share/mise/installs/node/24.15.0/bin/node",
      "/home/delorenj/code/skillex/dist/cli.js",
      "skill",
      "commands",
      "--path",
      "/home/delorenj/.hermes/profiles/flume-pm/cache/scratch/flume-126-ers9yc/alias",
      "--dry-run",
      "--json"
    ],
    "exit": 3,
    "stdout": {
      "schema": 2,
      "command": "skill commands",
      "ok": false,
      "exit": 3,
      "data": null,
      "findings": [
        {
          "code": "E_HUB_COMMANDS_IO",
          "severity": "error",
          "message": "Hub path component is not a real directory: /home/delorenj/.hermes/profiles/flume-pm/cache/scratch/flume-126-ers9yc/alias",
          "path": "/home/delorenj/.hermes/profiles/flume-pm/cache/scratch/flume-126-ers9yc/alias",
          "fix": "Check the hub and retry."
        }
      ]
    },
    "stderr": ""
  },
  {
    "argv": [
      "/home/delorenj/.local/share/mise/installs/node/24.15.0/bin/node",
      "/home/delorenj/code/skillex/dist/cli.js",
      "skill",
      "commands",
      "--path",
      "/home/delorenj/.hermes/profiles/flume-pm/cache/scratch/flume-126-amOXvQ/alias/toy",
      "--json"
    ],
    "exit": 3,
    "stdout": {
      "schema": 2,
      "command": "skill commands",
      "ok": false,
      "exit": 3,
      "data": null,
      "findings": [
        {
          "code": "E_HUB_COMMANDS_IO",
          "severity": "error",
          "message": "Hub path component is not a real directory: /home/delorenj/.hermes/profiles/flume-pm/cache/scratch/flume-126-amOXvQ/alias",
          "path": "/home/delorenj/.hermes/profiles/flume-pm/cache/scratch/flume-126-amOXvQ/alias/toy",
          "fix": "Check the hub and retry."
        }
      ]
    },
    "stderr": ""
  },
  {
    "argv": [
      "/home/delorenj/.local/share/mise/installs/node/24.15.0/bin/node",
      "/home/delorenj/code/skillex/dist/cli.js",
      "skill",
      "commands",
      "--path",
      "/home/delorenj/.hermes/profiles/flume-pm/cache/scratch/flume-126-amOXvQ/alias/toy",
      "--dry-run",
      "--json"
    ],
    "exit": 3,
    "stdout": {
      "schema": 2,
      "command": "skill commands",
      "ok": false,
      "exit": 3,
      "data": null,
      "findings": [
        {
          "code": "E_HUB_COMMANDS_IO",
          "severity": "error",
          "message": "Hub path component is not a real directory: /home/delorenj/.hermes/profiles/flume-pm/cache/scratch/flume-126-amOXvQ/alias",
          "path": "/home/delorenj/.hermes/profiles/flume-pm/cache/scratch/flume-126-amOXvQ/alias/toy",
          "fix": "Check the hub and retry."
        }
      ]
    },
    "stderr": ""
  },
  {
    "argv": [
      "/home/delorenj/.local/share/mise/installs/node/24.15.0/bin/node",
      "/home/delorenj/code/skillex/dist/cli.js",
      "skill",
      "commands",
      "--path",
      "/home/delorenj/.hermes/profiles/flume-pm/cache/scratch/flume-126-50Oxk1/skills/toy",
      "--json"
    ],
    "exit": 3,
    "stdout": {
      "schema": 2,
      "command": "skill commands",
      "ok": false,
      "exit": 3,
      "data": {
        "path": "/home/delorenj/.hermes/profiles/flume-pm/cache/scratch/flume-126-50Oxk1/skills/toy/SKILL.md",
        "changed": false,
        "skipped": false
      },
      "findings": [
        {
          "code": "E_HUB_COMMANDS_MARKERS",
          "severity": "error",
          "message": "Cannot read hub: SKILL.md must be a regular file",
          "path": "/home/delorenj/.hermes/profiles/flume-pm/cache/scratch/flume-126-50Oxk1/skills/toy/SKILL.md",
          "fix": "Restore a regular SKILL.md with one marker pair."
        }
      ]
    },
    "stderr": ""
  },
  {
    "argv": [
      "/home/delorenj/.local/share/mise/installs/node/24.15.0/bin/node",
      "/home/delorenj/code/skillex/dist/cli.js",
      "skill",
      "commands",
      "--path",
      "/home/delorenj/.hermes/profiles/flume-pm/cache/scratch/flume-126-50Oxk1/skills/toy",
      "--dry-run",
      "--json"
    ],
    "exit": 3,
    "stdout": {
      "schema": 2,
      "command": "skill commands",
      "ok": false,
      "exit": 3,
      "data": {
        "path": "/home/delorenj/.hermes/profiles/flume-pm/cache/scratch/flume-126-50Oxk1/skills/toy/SKILL.md",
        "changed": false,
        "skipped": false
      },
      "findings": [
        {
          "code": "E_HUB_COMMANDS_MARKERS",
          "severity": "error",
          "message": "Cannot read hub: SKILL.md must be a regular file",
          "path": "/home/delorenj/.hermes/profiles/flume-pm/cache/scratch/flume-126-50Oxk1/skills/toy/SKILL.md",
          "fix": "Restore a regular SKILL.md with one marker pair."
        }
      ]
    },
    "stderr": ""
  },
  {
    "argv": [
      "/home/delorenj/.local/share/mise/installs/node/24.15.0/bin/node",
      "/home/delorenj/code/skillex/dist/cli.js",
      "skill",
      "commands",
      "--path",
      "/home/delorenj/.hermes/profiles/flume-pm/cache/scratch/flume-126-kzPuLW/skills/toy",
      "--json"
    ],
    "exit": 3,
    "stdout": {
      "schema": 2,
      "command": "skill commands",
      "ok": false,
      "exit": 3,
      "data": {
        "path": "/home/delorenj/.hermes/profiles/flume-pm/cache/scratch/flume-126-kzPuLW/skills/toy/SKILL.md",
        "changed": false,
        "skipped": false
      },
      "findings": [
        {
          "code": "E_HUB_COMMANDS_SPEC_INVALID",
          "severity": "error",
          "message": "Invalid usage spec: spec must be a regular file of at most 1 MiB",
          "path": "/home/delorenj/.hermes/profiles/flume-pm/cache/scratch/flume-126-kzPuLW/skills/toy/usage.kdl",
          "fix": "Use a regular, valid usage.kdl file inside the hub."
        }
      ]
    },
    "stderr": ""
  },
  {
    "argv": [
      "/home/delorenj/.local/share/mise/installs/node/24.15.0/bin/node",
      "/home/delorenj/code/skillex/dist/cli.js",
      "skill",
      "commands",
      "--path",
      "/home/delorenj/.hermes/profiles/flume-pm/cache/scratch/flume-126-kzPuLW/skills/toy",
      "--dry-run",
      "--json"
    ],
    "exit": 3,
    "stdout": {
      "schema": 2,
      "command": "skill commands",
      "ok": false,
      "exit": 3,
      "data": {
        "path": "/home/delorenj/.hermes/profiles/flume-pm/cache/scratch/flume-126-kzPuLW/skills/toy/SKILL.md",
        "changed": false,
        "skipped": false
      },
      "findings": [
        {
          "code": "E_HUB_COMMANDS_SPEC_INVALID",
          "severity": "error",
          "message": "Invalid usage spec: spec must be a regular file of at most 1 MiB",
          "path": "/home/delorenj/.hermes/profiles/flume-pm/cache/scratch/flume-126-kzPuLW/skills/toy/usage.kdl",
          "fix": "Use a regular, valid usage.kdl file inside the hub."
        }
      ]
    },
    "stderr": ""
  },
  {
    "argv": [
      "/home/delorenj/.local/share/mise/installs/node/24.15.0/bin/node",
      "/home/delorenj/code/skillex/dist/cli.js",
      "skill",
      "commands",
      "--path",
      "/home/delorenj/.hermes/profiles/flume-pm/cache/scratch/flume-126-2119Tr/alias",
      "--json"
    ],
    "exit": 3,
    "stdout": {
      "schema": 2,
      "command": "skill commands",
      "ok": false,
      "exit": 3,
      "data": null,
      "findings": [
        {
          "code": "E_HUB_COMMANDS_IO",
          "severity": "error",
          "message": "Hub path component is not a real directory: /home/delorenj/.hermes/profiles/flume-pm/cache/scratch/flume-126-2119Tr/alias",
          "path": "/home/delorenj/.hermes/profiles/flume-pm/cache/scratch/flume-126-2119Tr/alias",
          "fix": "Check the hub and retry."
        }
      ]
    },
    "stderr": ""
  },
  {
    "argv": [
      "/home/delorenj/.local/share/mise/installs/node/24.15.0/bin/node",
      "/home/delorenj/code/skillex/dist/cli.js",
      "skill",
      "commands",
      "--path",
      "/home/delorenj/.hermes/profiles/flume-pm/cache/scratch/flume-126-2119Tr/alias",
      "--dry-run",
      "--json"
    ],
    "exit": 3,
    "stdout": {
      "schema": 2,
      "command": "skill commands",
      "ok": false,
      "exit": 3,
      "data": null,
      "findings": [
        {
          "code": "E_HUB_COMMANDS_IO",
          "severity": "error",
          "message": "Hub path component is not a real directory: /home/delorenj/.hermes/profiles/flume-pm/cache/scratch/flume-126-2119Tr/alias",
          "path": "/home/delorenj/.hermes/profiles/flume-pm/cache/scratch/flume-126-2119Tr/alias",
          "fix": "Check the hub and retry."
        }
      ]
    },
    "stderr": ""
  },
  {
    "argv": [
      "/home/delorenj/.local/share/mise/installs/node/24.15.0/bin/node",
      "/home/delorenj/code/skillex/dist/cli.js",
      "skill",
      "commands",
      "--path",
      "/home/delorenj/.hermes/profiles/flume-pm/cache/scratch/flume-126-qunxJ1/alias/toy",
      "--json"
    ],
    "exit": 3,
    "stdout": {
      "schema": 2,
      "command": "skill commands",
      "ok": false,
      "exit": 3,
      "data": null,
      "findings": [
        {
          "code": "E_HUB_COMMANDS_IO",
          "severity": "error",
          "message": "ENOENT: no such file or directory, lstat '/home/delorenj/.hermes/profiles/flume-pm/cache/scratch/flume-126-qunxJ1/alias/toy'",
          "path": "/home/delorenj/.hermes/profiles/flume-pm/cache/scratch/flume-126-qunxJ1/alias/toy",
          "fix": "Check the hub and retry."
        }
      ]
    },
    "stderr": ""
  },
  {
    "argv": [
      "/home/delorenj/.local/share/mise/installs/node/24.15.0/bin/node",
      "/home/delorenj/code/skillex/dist/cli.js",
      "skill",
      "commands",
      "--path",
      "/home/delorenj/.hermes/profiles/flume-pm/cache/scratch/flume-126-qunxJ1/alias/toy",
      "--dry-run",
      "--json"
    ],
    "exit": 3,
    "stdout": {
      "schema": 2,
      "command": "skill commands",
      "ok": false,
      "exit": 3,
      "data": null,
      "findings": [
        {
          "code": "E_HUB_COMMANDS_IO",
          "severity": "error",
          "message": "ENOENT: no such file or directory, lstat '/home/delorenj/.hermes/profiles/flume-pm/cache/scratch/flume-126-qunxJ1/alias/toy'",
          "path": "/home/delorenj/.hermes/profiles/flume-pm/cache/scratch/flume-126-qunxJ1/alias/toy",
          "fix": "Check the hub and retry."
        }
      ]
    },
    "stderr": ""
  },
  {
    "argv": [
      "/home/delorenj/.local/share/mise/installs/node/24.15.0/bin/node",
      "/home/delorenj/code/skillex/dist/cli.js",
      "skill",
      "commands",
      "--path",
      "/home/delorenj/.hermes/profiles/flume-pm/cache/scratch/flume-126-cTR9qt/skills/toy",
      "--json"
    ],
    "exit": 3,
    "stdout": {
      "schema": 2,
      "command": "skill commands",
      "ok": false,
      "exit": 3,
      "data": {
        "path": "/home/delorenj/.hermes/profiles/flume-pm/cache/scratch/flume-126-cTR9qt/skills/toy/SKILL.md",
        "changed": false,
        "skipped": false
      },
      "findings": [
        {
          "code": "E_HUB_COMMANDS_MARKERS",
          "severity": "error",
          "message": "Cannot read hub: SKILL.md must be a regular file",
          "path": "/home/delorenj/.hermes/profiles/flume-pm/cache/scratch/flume-126-cTR9qt/skills/toy/SKILL.md",
          "fix": "Restore a regular SKILL.md with one marker pair."
        }
      ]
    },
    "stderr": ""
  },
  {
    "argv": [
      "/home/delorenj/.local/share/mise/installs/node/24.15.0/bin/node",
      "/home/delorenj/code/skillex/dist/cli.js",
      "skill",
      "commands",
      "--path",
      "/home/delorenj/.hermes/profiles/flume-pm/cache/scratch/flume-126-cTR9qt/skills/toy",
      "--dry-run",
      "--json"
    ],
    "exit": 3,
    "stdout": {
      "schema": 2,
      "command": "skill commands",
      "ok": false,
      "exit": 3,
      "data": {
        "path": "/home/delorenj/.hermes/profiles/flume-pm/cache/scratch/flume-126-cTR9qt/skills/toy/SKILL.md",
        "changed": false,
        "skipped": false
      },
      "findings": [
        {
          "code": "E_HUB_COMMANDS_MARKERS",
          "severity": "error",
          "message": "Cannot read hub: SKILL.md must be a regular file",
          "path": "/home/delorenj/.hermes/profiles/flume-pm/cache/scratch/flume-126-cTR9qt/skills/toy/SKILL.md",
          "fix": "Restore a regular SKILL.md with one marker pair."
        }
      ]
    },
    "stderr": ""
  },
  {
    "argv": [
      "/home/delorenj/.local/share/mise/installs/node/24.15.0/bin/node",
      "/home/delorenj/code/skillex/dist/cli.js",
      "skill",
      "commands",
      "--path",
      "/home/delorenj/.hermes/profiles/flume-pm/cache/scratch/flume-126-ZZY80y/skills/toy",
      "--json"
    ],
    "exit": 3,
    "stdout": {
      "schema": 2,
      "command": "skill commands",
      "ok": false,
      "exit": 3,
      "data": {
        "path": "/home/delorenj/.hermes/profiles/flume-pm/cache/scratch/flume-126-ZZY80y/skills/toy/SKILL.md",
        "changed": false,
        "skipped": false
      },
      "findings": [
        {
          "code": "E_HUB_COMMANDS_SPEC_INVALID",
          "severity": "error",
          "message": "Invalid usage spec: spec must be a regular file of at most 1 MiB",
          "path": "/home/delorenj/.hermes/profiles/flume-pm/cache/scratch/flume-126-ZZY80y/skills/toy/usage.kdl",
          "fix": "Use a regular, valid usage.kdl file inside the hub."
        }
      ]
    },
    "stderr": ""
  },
  {
    "argv": [
      "/home/delorenj/.local/share/mise/installs/node/24.15.0/bin/node",
      "/home/delorenj/code/skillex/dist/cli.js",
      "skill",
      "commands",
      "--path",
      "/home/delorenj/.hermes/profiles/flume-pm/cache/scratch/flume-126-ZZY80y/skills/toy",
      "--dry-run",
      "--json"
    ],
    "exit": 3,
    "stdout": {
      "schema": 2,
      "command": "skill commands",
      "ok": false,
      "exit": 3,
      "data": {
        "path": "/home/delorenj/.hermes/profiles/flume-pm/cache/scratch/flume-126-ZZY80y/skills/toy/SKILL.md",
        "changed": false,
        "skipped": false
      },
      "findings": [
        {
          "code": "E_HUB_COMMANDS_SPEC_INVALID",
          "severity": "error",
          "message": "Invalid usage spec: spec must be a regular file of at most 1 MiB",
          "path": "/home/delorenj/.hermes/profiles/flume-pm/cache/scratch/flume-126-ZZY80y/skills/toy/usage.kdl",
          "fix": "Use a regular, valid usage.kdl file inside the hub."
        }
      ]
    },
    "stderr": ""
  }
]
```
