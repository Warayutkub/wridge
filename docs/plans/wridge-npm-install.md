# แผน: ติดตั้ง wridge (npm) ทั้งเครื่อง หรือรายโปรเจกต์ (1.12.0)

ตกลงกัน 2026-12-16 (D-10) · branch `feat/install-modes`

## ที่ตกลง
- **ทั้งเครื่อง (ใช้คนเดียว):** `npm install -g @warayut/wridge` แล้ว `wridge setup` เปิดหน้าเว็บ มีปุ่ม "เพิ่มใน Claude Code / Cursor / VS Code / Claude Desktop"
- **รายโปรเจกต์ (แชร์ให้ทีมผ่าน git):** `npx @warayut/wridge init` ในโฟลเดอร์โปรเจกต์ ติดตั้งเป็น devDependency (ล็อกเวอร์ชัน) และเขียนไฟล์ตั้งค่า AI ของโปรเจกต์ให้ commit
- **skill** อยู่ในแพ็กเกจ wridge เหมือนเดิม (AI ดึงผ่าน `get_skill`) ไม่เขียนลงโปรเจกต์
- **plugin Figma** มีที่เดียวต่อเครื่อง `~/.wridge/figma-plugin` ไม่ว่าติดตั้งแบบไหน; wridge อัปเดตให้เองตอนเริ่ม เฉพาะเมื่อเวอร์ชันใหม่กว่า
- **ปุ่ม "ดูรหัส"** ในหน้าต่าง plugin ตอนรอจับคู่ เปิดหน้าที่มีรหัส (npm: dashboard ในเบราว์เซอร์, แอป: หน้าต่างแอป)
- `npx -y @warayut/wridge` แบบเดิมยังใช้ได้

## ไฟล์ตั้งค่าที่เขียน
| แอป | ทั้งเครื่อง (`setup`) | โปรเจกต์ (`init`) |
|---|---|---|
| Claude Code | `claude mcp add-json --scope user wridge -` (ไม่เขียน `~/.claude.json` เอง เพราะ Claude Code เขียนไฟล์นี้อยู่ตลอด) | `.mcp.json`: `node ${CLAUDE_PROJECT_DIR:-.}/node_modules/@warayut/wridge/bin.mjs` |
| Cursor | `~/.cursor/mcp.json` (`mcpServers`) | `.cursor/mcp.json`: `node ${workspaceFolder}/node_modules/@warayut/wridge/bin.mjs` |
| VS Code | ไฟล์ `mcp.json` ของ user profile (`servers`) | `.vscode/mcp.json`: `cwd: ${workspaceFolder}`, `node node_modules/@warayut/wridge/bin.mjs` |
| Claude Desktop | `claude_desktop_config.json` (Windows `%APPDATA%\Claude`, Mac `~/Library/Application Support/Claude`) | — |

- ไฟล์ของโปรเจกต์สั่ง `node` ตรง ๆ: ใช้ได้ทั้ง Windows และ Mac ในไฟล์เดียว (`npx` บน Windows ต้อง `cmd /c` ซึ่งพังบน Mac)
- ทั้งเครื่องสั่งคำสั่ง `wridge` (Windows: `cmd /c wridge`); ถ้า `setup` ถูกรันผ่าน npx (ไม่ได้ติดตั้ง global) ใช้ `npx -y @warayut/wridge` แทน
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

## อ้างอิง (อ่าน 2026-12-16)
- Claude Code: https://code.claude.com/docs/en/mcp (`.mcp.json`, `${VAR:-default}`, `CLAUDE_PROJECT_DIR`, `add-json --scope user`, ขออนุมัติ server ของโปรเจกต์)
- VS Code: https://code.visualstudio.com/docs/copilot/reference/mcp-configuration (`servers`, `cwd` ค่าเริ่มต้นเป็น workspace folder; `.vscode/mcp.json` และ profile `mcp.json` เลิกใช้ ก.พ. 2027 → ต่อไปย้ายไป `.mcp.json` / `~/.copilot/mcp-config.json`)
- Cursor: `~/.cursor/mcp.json`, `.cursor/mcp.json`, `${workspaceFolder}` (เอกสาร cursor.com ย้ายไป docs.grok.com; ยังไม่ได้อ่านตัวเต็ม)
