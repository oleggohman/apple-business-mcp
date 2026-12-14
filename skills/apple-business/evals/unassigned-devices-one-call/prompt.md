---
tags: [skill-creator]
max_turns: 20
timeout_seconds: 600
allowed_tools:
  [
    Read,
    Glob,
    Grep,
    Skill,
    mcp__plugin_apple-business_apple-business__list_org_devices,
    mcp__plugin_apple-business_apple-business__list_mdm_servers,
    mcp__plugin_apple-business_apple-business__list_devices_for_mdm_server,
    mcp__plugin_apple-business_apple-business__get_org_device,
  ]
---

Find all devices in Apple Business Manager that are not assigned to any MDM server.
