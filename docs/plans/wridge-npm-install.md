# แผน: ติดตั้ง wridge (npm) ทั้งเครื่อง หรือรายโปรเจกต์ (1.12.0)

ตกลงกัน 2026-12-16 (D-10) · branch `feat/install-modes`

## ที่ตกลง
- **ทั้งเครื่อง (ใช้คนเดียว):** `npm install -g @warayut/wridge` แล้ว `wridge setup` เปิดหน้าเว็บ มีปุ่ม "เพิ่ม" ให้แอป AI ที่เจอในเครื่อง
- **ใช้ได้กับแอป AI ทุกตัวที่รองรับ MCP** (ผู้ใช้ขอ 2026-12-16 "ไม่อยากให้ฟิก"): รายการแอปเป็นตารางเดียว (`APP_LIST` ใน legacy-node/install.mjs) เพิ่มแอปใหม่ได้ทีละแถว; แอปที่ไม่อยู่ในตาราง ใช้การ์ด "แอป AI อื่น ๆ" (ชื่อ/คำสั่ง/args, JSON `mcpServers`, ข้อความให้ AI ในแอปนั้นเพิ่มเอง) · AI บนเว็บ (ChatGPT, claude.ai ในเบราว์เซอร์) ต่อโปรแกรมในเครื่องไม่ได้
- **รายโปรเจกต์ (แชร์ให้ทีมผ่าน git):** `npx @warayut/wridge init` ในโฟลเดอร์โปรเจกต์ ติดตั้งเป็น devDependency (ล็อกเวอร์ชัน) และเขียนไฟล์ตั้งค่า AI ของโปรเจกต์ให้ commit
- **skill** อยู่ในแพ็กเกจ wridge เหมือนเดิม (AI ดึงผ่าน `get_skill`) ไม่เขียนลงโปรเจกต์
- **plugin Figma** มีที่เดียวต่อเครื่อง `~/.wridge/figma-plugin` ไม่ว่าติดตั้งแบบไหน; wridge อัปเดตให้เองตอนเริ่ม เฉพาะเมื่อเวอร์ชันใหม่กว่า
- **ปุ่ม "ดูรหัส"** ในหน้าต่าง plugin ตอนรอจับคู่ เปิดหน้าที่มีรหัส (npm: dashboard ในเบราว์เซอร์, แอป: หน้าต่างแอป)
- `npx -y @warayut/wridge` แบบเดิมยังใช้ได้

## ไฟล์ตั้งค่าที่เขียน
| แอป | ทั้งเครื่อง (`setup`) | โปรเจกต์ (`init`) |
|---|---|---|
| Claude Code | `~/.claude.json` `mcpServers` (`type: stdio`) | `.mcp.json`: `node node_modules/@warayut/wridge/bin.mjs` (ไม่ใส่ `type` เพื่อให้ Copilot CLI อ่านไฟล์เดียวกันได้) |
| Claude Desktop | `claude_desktop_config.json` (Windows `%APPDATA%\Claude`, Mac `~/Library/Application Support/Claude`) | — |
| Cursor | `~/.cursor/mcp.json` (`mcpServers`) | `.cursor/mcp.json`: `node ${workspaceFolder}/node_modules/@warayut/wridge/bin.mjs` |
| VS Code | ไฟล์ `mcp.json` ของ user profile (`servers`, `type: stdio`) | `.vscode/mcp.json`: `cwd: ${workspaceFolder}`, `node node_modules/@warayut/wridge/bin.mjs` |
| Codex | `$CODEX_HOME/config.toml` (`~/.codex`) ตาราง `[mcp_servers.wridge]` แก้ทีละบรรทัด คอมเมนต์ที่อื่นอยู่ครบ | — |
| Antigravity | `~/.gemini/config/mcp_config.json` (`mcpServers`) | — |
| Gemini CLI | `~/.gemini/settings.json` (`mcpServers`; ดูว่าเคยใช้จากไฟล์นี้ ไม่ใช่โฟลเดอร์ `.gemini` เพราะ Antigravity ใช้ด้วย) | — |
| GitHub Copilot CLI | `$COPILOT_HOME/mcp-config.json` (`~/.copilot`; `type: local`, `tools: ["*"]`) | อ่าน `.mcp.json` |
| Windsurf (Devin Desktop) | `%APPDATA%\devin` / `~/.config/devin` `mcp_config.json`; ถ้ายังไม่มีโฟลเดอร์นี้แต่มี `~/.codeium/windsurf` ใช้ไฟล์เก่านั้น | — |
| Kiro | `$KIRO_HOME/settings/mcp.json` (`~/.kiro`) | — |
| LM Studio | `~/.lmstudio/mcp.json` (`mcpServers`; รูปแบบตามที่บล็อกบอกว่าเหมือน Cursor) | — |

- ไม่ได้ทำปุ่มให้ (ใช้การ์ดแอปอื่น ๆ): Zed (ไฟล์มีคอมเมนต์ ที่อยู่บน Mac/Windows ไม่ชัด), Cline (ที่อยู่ของ extension ไม่มีในเอกสาร), Continue และ Goose (YAML), opencode (รูปแบบ V1/V2 ยังไม่ชัด)
- โปรเจกต์: ทำไฟล์ให้เฉพาะ 3 ตัวที่เอกสารยืนยันว่าทางไฟล์แบบ relative ใช้ได้; แอปอื่น `init` บอกค่าให้ใส่เอง
- **เปลี่ยนจากแผนเดิม:** Claude Code เขียน `~/.claude.json` ตรง ๆ (แทน `claude mcp add-json`) เพราะคำสั่ง `claude` มักไม่อยู่ใน PATH (ผู้ใช้แอปเดสก์ท็อป) และแอป wridge ก็เขียนไฟล์นี้แบบเดียวกันมาตลอด; เขียนแบบสลับไฟล์ทั้งก้อน แตะแค่ `mcpServers.wridge`

- ไฟล์ของโปรเจกต์สั่ง `node` ตรง ๆ: ใช้ได้ทั้ง Windows และ Mac ในไฟล์เดียว (`npx` บน Windows ต้อง `cmd /c` ซึ่งพังบน Mac)
- ทั้งเครื่องสั่ง `node` ตัวนี้ + `bin.mjs` ด้วยทางเต็ม (เปลี่ยนจากแผนเดิมที่สั่ง `wridge`): ไม่ต้องพึ่ง PATH (แอปที่เปิดจาก Dock บน Mac ไม่ได้ PATH ของ shell) ไม่ต้อง `cmd /c` บน Windows และ `npm update -g` ทางเดิมยังอยู่; ถ้า `setup` ถูกรันผ่าน npx หรือจาก node_modules ของโปรเจกต์ ใช้ `npx -y @warayut/wridge` (Windows `cmd /c npx -y @warayut/wridge`)
- แตะแค่ key `wridge` ในไฟล์ ที่เหลือคงไว้; สำรองไฟล์เดิมเป็น `.wridge-backup` ก่อนแก้ครั้งแรก; ถ้าไฟล์มีคอมเมนต์หรืออ่านไม่ได้ ไม่แก้ ให้ข้อความไปวางเอง
- `init` ต้องมี `package.json` (ไม่มีก็บอกให้ `npm init -y` หรือใช้ `wridge setup`)

## ความปลอดภัยของหน้า setup
- server แยก ฟังที่ `127.0.0.1` พอร์ตสุ่ม และ URL มีรหัสลับ (token) ทุกคำสั่งที่เขียนไฟล์ต้องมี token, Host ต้องเป็น 127.0.0.1/localhost, Origin ต้องเป็นหน้าเดียวกัน
- ไม่ใส่ API เขียนไฟล์ใน dashboard ที่เปิดตลอด (พอร์ต 3156)
- `show-app` จากหน้าต่างที่ยังไม่จับคู่: ต้องส่ง hello ก่อน และรับได้ครั้งเดียวทุก 3 วิ

## ขั้นงาน
- I1 plugin อัปเดตเอง + `show-app` ตอนรอจับคู่ (Node + Rust) + ปุ่มในหน้าต่าง plugin
- I2 `wridge setup` + หน้าเว็บ
- I3 `wridge init`
- I4 คำสั่งอื่น: `wridge` เฉย ๆ ในหน้าต่างพิมพ์คำสั่ง → แสดงวิธีใช้ (ไม่ค้างรอ MCP); `wridge update`
- I5 help, README, AI_GUIDE, dashboard; เทส; 1.12.0; pack; ลองติดตั้งจริงทั้งสองแบบ; installer

สถานะ 2026-12-16: I1–I5 เสร็จบน `feat/install-modes` (ยังไม่ push) · Node 150 เทส (ผ่าน 147 ข้าม 3) · Rust 71 ผ่าน · ติดตั้งจริงจาก tgz: global ใน prefix ชั่วคราว → `wridge setup` เพิ่มให้ Claude Code / Codex / Copilot CLI → เปิด MCP ตามคำสั่งในไฟล์ได้ 41 tools; โปรเจกต์ → `init` 3 ไฟล์ → เปิดได้ทั้ง 3 แบบ
ยังไม่ได้ลอง: Figma จริง (ปุ่ม Show the code, plugin ที่อัปเดตเอง), Mac, แอป AI จริงอ่านไฟล์ที่เขียน (ทดสอบด้วยการเปิดคำสั่งเดียวกับที่แอปจะเปิด)

## อ้างอิง (อ่าน 2026-12-16)
- Claude Code: https://code.claude.com/docs/en/mcp (`.mcp.json`, `${VAR:-default}`, `CLAUDE_PROJECT_DIR`, `add-json --scope user`, ขออนุมัติ server ของโปรเจกต์)
- VS Code: https://code.visualstudio.com/docs/copilot/reference/mcp-configuration (`servers`, `cwd` ค่าเริ่มต้นเป็น workspace folder; `.vscode/mcp.json` และ profile `mcp.json` เลิกใช้ ก.พ. 2027 → ต่อไปย้ายไป `.mcp.json` / `~/.copilot/mcp-config.json`)
- Cursor: `~/.cursor/mcp.json`, `.cursor/mcp.json`, `${workspaceFolder}` (เอกสาร cursor.com ย้ายไป docs.grok.com; ยังไม่ได้อ่านตัวเต็ม)
- แอปอื่น (อ่าน 2026-12-16): Windsurf/Devin docs.devin.ai/windsurf/plugins/cascade/mcp.md · Gemini CLI geminicli.com/docs/tools/mcp-server/ · Antigravity antigravity.google/docs/mcp · Kiro kiro.dev/docs/mcp/configuration/ · Codex learn.chatgpt.com/docs/extend/mcp?surface=cli · LM Studio lmstudio.ai/blog/lmstudio-v0.3.17 · Copilot CLI docs.github.com/en/copilot/how-tos/copilot-cli/customize-copilot/add-mcp-servers · Zed zed.dev/docs/ai/mcp · Cline docs.cline.bot/mcp/configuring-mcp-servers · Continue docs.continue.dev/customize/deep-dives/mcp · Goose goose-docs.ai/docs/guides/config-files · opencode opencode.ai/docs/mcp-servers/
