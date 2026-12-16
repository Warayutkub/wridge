# แผน: wridge บน npm (เดิมชื่อ wridge-frontend)

สถานะ: **อนุมัติแล้ว 2026-12-16** · ทำบน branch `feat/frontend-npm` · การ์ด T-23 · decision D-8
ความคืบหน้า: F1 ✓ · F2 ✓ · F3 ✓ (2026-12-16) · F4 ไม่ทำ (ไม่ขึ้น Community) · F5 ✓ ออกแล้ว 2026-12-16: npm `@warayut/wridge` 1.11.0 + GitHub Release v1.11.0
- F5 (2026-12-16): ขึ้นเวอร์ชัน 1.11.0; เทสบน Linux ผ่าน 41 ข้อ (home server, container `node:22-slim` ที่ลบทิ้งแล้ว): ติดตั้งจาก tarball, MCP, หน้า dashboard, AI 2 ตัว, จับคู่, รับช่วงต่อ, คำสั่ง `plugin`/`status`/`open`
  - เจอระหว่างเทส: ตัวที่ส่งต่อเคยรับช่วงเป็นศูนย์กลางก็ต่อเมื่อ AI เรียกเครื่องมือครั้งถัดไป ตอนนี้เช็กทุก 2 วิแล้วรับช่วงเอง (เฉพาะศูนย์กลางที่เป็น npm ไม่แย่งพอร์ตของแอป)
  - Mac ยังไม่ได้เทส
  - npm ไม่รับชื่อ `wridge` (คล้าย `write`) จึงใช้ `@warayut/wridge`; แพ็กเกจใหม่ผ่าน staged publishing: ขึ้น `0.0.0-stage` ก่อน แล้วเจ้าของกด Approve (2FA) ที่ Staged Packages
  - Release v1.11.0 แนบ installer ที่ build จาก ce66ced (ก่อนเปลี่ยนเป็นชื่อ scoped) ต่างกันแค่ข้อความในส่วนของ npm ที่แอปตัดทิ้ง

## เป้าหมาย
แจก wridge รุ่นสำหรับคนทำ **frontend** ให้ใช้ได้ทุกระบบ ทั้ง Windows, Mac และ Linux (แอปตอนนี้ลงได้แค่ Windows) ติดตั้งด้วยคำสั่งเดียว:

```
claude mcp add wridge -- npx -y @warayut/wridge
```

ใน Cursor, VS Code และ Claude Desktop ก็ใส่คำสั่งเดียวกันใน config ของ MCP

**มี**
- ตัวเชื่อม Figma
- เครื่องมือ Figma ทั้งหมด: อ่าน, สร้าง, แก้, `design_map`, `get_tokens`, `get_design_context`, motion, FigJam
- skill ออกแบบ
- skill ทำหน้าเว็บ/แอปจากดีไซน์
- หน้า localhost (`http://localhost:3156`) แบบย่อของแอป

**ไม่มี** (ยังเป็นของแอปเต็มตัว)
- code graph
- project memory
- tasks และ reports
- load test
- หน้า Tasks, Reports, Brain, Code graph, Data, Flows, GitHub และ Settings ของแอป

## ทำจากอะไร
- ใช้ **Node engine (`legacy-node/`)** ที่มีอยู่แล้ว
  - เป็น JS ล้วน ไม่มี native module จึงใช้ได้ทุกระบบ
  - ทุกวันนี้ Node engine ถูกทำให้ตรงกับ Rust ทุกครั้งที่เพิ่มเครื่องมืออยู่แล้ว แพ็กเกจนี้เป็นแค่ "อีกวิธีแจก" ของ engine เดิม ภาระดูแลแทบไม่เพิ่ม
- ไม่ใช้ Rust เพราะต้อง build แยกทุกระบบแล้วแจกเป็น binary ทีละ OS ซึ่งยุ่งกว่ามาก
- **ระบบคัดเครื่องมือมีอยู่แล้ว:** profile (`core` / `code` / `prototype` / `figjam`) และ skill ที่มี `area` อยู่ในไฟล์ จะเพิ่ม profile `frontend` อีกตัว

## Skill ที่ใส่ (เสนอ 18 ตัว)
| กลุ่ม | skill |
|---|---|
| ออกแบบ (8) | critique, design-direction, interaction-patterns, prototyping, responsive, ui-visual, ux-foundations, vector-shapes |
| ออกแบบ + motion / a11y (4) | accessibility, motion, motion-craft, motion-landing |
| ทำ frontend (6) | design-to-code, code-react-next, code-html-css, code-flutter, interaction-code, web-performance |
| ถามคุณ (2) | seo, code-review |

**ไม่ใส่:** backend-*, deploy-ops, docs-migrations, payments-th, realtime, reliability, scale-traffic, line-integration, code-graph, testing-ci, git-team, privacy-pdpa, system-design, reports-tasks

**ปัญหาที่ต้องแก้:** skill บางตัวและ AI_GUIDE อ้างถึงเครื่องมือที่รุ่นนี้ไม่มี เช่น
- `code_graph find`
- `project_memory`
- ส่วน "Tasks and reports"

**ทางแก้:** ใช้ไฟล์ต้นฉบับชุดเดียว แล้วใส่เครื่องหมายแยกรุ่นในเนื้อหา
- ส่วนของแอปเท่านั้นครอบด้วย `<!-- app -->…<!-- /app -->`
- ส่วนที่รุ่น frontend ใช้แทนครอบด้วย `<!-- frontend -->…<!-- /frontend -->` เช่น "ค้นในโปรเจกต์ (grep) หา component ที่มีอยู่ก่อนสร้างใหม่"
- ตอน build แพ็กเกจ ตัดส่วนที่ไม่ใช่ของรุ่นนั้นออก ส่วนแอปตัดส่วน `frontend` ออก
- ผลคือ skill ไม่แตกเป็นสองชุด

## หน้า localhost (เพิ่ม 2026-12-16)
เปิดที่ `http://localhost:3156` เหมือนแอป ใช้หน้าเดิมของแอป (`web/`) แล้วซ่อนเมนูที่รุ่นนี้ไม่มี ไม่เขียนใหม่
- **มี:** หน้าควบคุม (plugin ต่อไหม, ไฟล์ Figma ไหน, AI กี่ตัว, คำสั่งล่าสุด), Skills 18 ตัว (อ่านอย่างเดียว), Motion (ถ้าไม่พึ่งของแอป), วิธีลง plugin + รหัสจับคู่ (F3)
  - ทำจริง: หน้าควบคุม + Skills + 404 และป้ายรหัสจับคู่บนหน้าควบคุม
  - Motion ไม่ได้ใส่ เพราะอ่านไฟล์ Lottie จากโฟลเดอร์โปรเจกต์โค้ด (`/api/code/projects`, ตัวเลือกโฟลเดอร์ของ Windows) ซึ่งรุ่นนี้ไม่มี
- **ไม่มี:** Tasks, Reports, Brain, Code graph, Data, Flows, GitHub, Settings ของแอป
- **เปิดยังไง:** server เปิดหน้าให้เองตอน AI เริ่ม แต่ไม่เด้งเบราว์เซอร์ คนพิมพ์ `npx @warayut/wridge open` หรือเปิดลิงก์เอง ถ้าแอปเปิดอยู่ หน้า 3156 เป็นของแอป
- **ความปลอดภัย:** bind `127.0.0.1` และใช้ตัวกัน Host/Origin ชุดเดิม

## เครื่องมือที่ใส่
- **ใส่:** ทุกตัวใน `tools.mjs` ที่คุยกับ Figma รวมถึง `map_component` / `get_component_map` ซึ่งเขียนแค่ไฟล์ JSON ในโปรเจกต์ ไม่ใช้ฐานข้อมูล
- **ใส่ด้วย (meta):** `run_batch`, `call_tool`, `describe_tool`, `get_skill`, `use_file`
- **ไม่ใส่:** `code_graph*`, `code_design_sync`, `project_knowledge`, `project_memory`, `tasks`, `report`, `load_test`, `check_flows`
  - เหตุผล: ทุกตัวต้องใช้ SQLite หรือ code graph
- **ต้องแก้ใน `tools.mjs`:** ตอนนี้ import code graph ตั้งแต่บรรทัดบน ๆ ซึ่งลาก `node:sqlite` กับ tree-sitter มาด้วย ต้องแยกเครื่องมือฝั่งแอปไปไว้อีกไฟล์ หรือเปลี่ยนเป็น import ตอนใช้
  - ผลที่ได้: แพ็กเกจไม่ต้องมี SQLite และใช้ได้กับ Node 20 ขึ้นไป
  - เงื่อนไข: parity test ระหว่าง Node กับ Rust ต้องผ่านเหมือนเดิม

## ตัวเชื่อม: หลาย AI ใช้พร้อมกัน และอยู่ร่วมกับแอป
ปัญหา: AI แต่ละตัว (Claude Code, Cursor …) เปิด process ของตัวเอง แต่มีได้แค่ตัวเดียวที่ถือ port 3155 ที่ plugin ต่อเข้ามา

```
AI ตัวแรก ─► wridge (npm) (ศูนย์กลาง: ถือ 3155 ให้ plugin + 3156 API)
AI ตัวที่สอง ─► wridge (npm) ─► ส่งต่อผ่าน 3156 ไปที่ศูนย์กลาง
แอป wridge เปิดอยู่ (Windows) ─► แอปเป็นศูนย์กลาง ทุกตัวส่งต่อไปที่แอป
```

- **เลือกศูนย์กลาง:** ตัวที่จอง port ได้ก่อนเป็นศูนย์กลาง ตัวอื่นเช็ก `GET /api/status` ว่าเป็น wridge จริงแล้วค่อยส่งต่อผ่าน `/api/tool` ซึ่งเป็น API เดิมของแอป
- **ศูนย์กลางปิดไป** (เช่น ปิด AI ตัวแรก): ตัวถัดไปที่ถูกเรียกจะขึ้นเป็นศูนย์กลางแทน และ plugin ต่อใหม่เองอยู่แล้ว
- **แยก session ต่อ AI:** ใช้ `X-Wridge-Session` แบบเดิม จึงไม่แย่งไฟล์กัน
- **โฟลเดอร์โปรเจกต์:** ค่าเริ่มต้นคือโฟลเดอร์ที่ AI เปิดอยู่ (`cwd`) ใช้กับ `get_tokens outFile`, `export_assets` และ `map_component`

## Figma plugin: ให้คนอื่นลงยังไง
plugin ตัวเดียวใช้ร่วมกันทั้งแอปและ npm

**ขั้นที่ 1: แนบไปกับแพ็กเกจ** (ไม่ต้องรอใคร)
- คำสั่ง `npx @warayut/wridge plugin` คัดลอก plugin ไปไว้ที่ถาวร (`~/.wridge/figma-plugin`) แล้วบอกขั้นตอน: Figma → Plugins → Development → Import plugin from manifest
- **ข้อจำกัด:** ใช้ได้แค่ Figma แบบแอป (Windows/Mac) **Linux ใช้ไม่ได้** เพราะไม่มีแอป Figma และ Figma บนเว็บ import plugin แบบ development ไม่ได้

**ขั้นที่ 2: เผยแพร่บน Figma Community** — **ไม่ทำ (ตัดสิน 2026-12-16)** แจก plugin แบบขั้นที่ 1 อย่างเดียว เก็บรายละเอียดข้างล่างไว้เผื่อเปลี่ยนใจ
- เอกสาร Figma ยอมให้ `allowedDomains` มี localhost ได้ แต่ต้องเขียน `reasoning` และข้อความนี้จะแสดงบนหน้า Community เช่น "ต่อกับ wridge ที่รันอยู่บนเครื่องของคุณเท่านั้น ไม่ส่งข้อมูลออกนอกเครื่อง"
- **ปิด `enablePrivatePluginApi`** เพราะ plugin สาธารณะใช้ไม่ได้
  - ตอนนี้ใช้อยู่แค่ `figma.fileKey` ไว้ให้หน้าต่างแอปจำไฟล์ได้แม้เปลี่ยนชื่อ และโค้ดรับกรณีไม่มีค่าไว้แล้ว (`?? null`)
  - ผลกระทบมีแค่ความสามารถเล็ก ๆ นั้นหายไป
- ใช้ plugin id เดิมที่บัญชีคุณมีอยู่แล้ว ต้องผ่านการรีวิวของ Figma ซึ่งใช้เวลาหลายวัน
- **ยังต้องทดสอบ:** Figma บนเว็บต่อ localhost ได้จริงไหม เพราะเบราว์เซอร์เริ่มเข้มเรื่องหน้าเว็บที่ต่อเข้าเครื่องตัวเอง
- เวอร์ชัน plugin บน Community อัปเดตเองตามจังหวะ Figma ไม่ตรงกับเวอร์ชัน npm ทุกครั้ง ฝั่ง server จึงต้องรับ plugin ที่เก่าหรือใหม่กว่าได้ และถ้าเข้ากันไม่ได้ต้องบอกให้ชัด เช่น "อัปเดต plugin" หรือ "`npx -y @warayut/wridge@latest`"

## ความปลอดภัย (ต้องทำก่อนแจกคนอื่น)
- **ปัญหา:** ตอนนี้ port ของ plugin รับทุกการเชื่อมต่อที่ Origin เป็น `null` หรือไม่มี Origin เว็บไหนก็ได้ที่ทำ sandboxed iframe จะได้ Origin `null` เหมือนกัน จึงแอบอ้างเป็น plugin ได้ ผลคือเห็นคำสั่งที่ AI ส่ง และส่งข้อมูลปลอมกลับได้
  - ช่องนี้มีอยู่แล้วในแอป แต่พอแจกคนอื่นต้องปิดให้ได้
- **เสนอให้จับคู่ครั้งเดียวต่อเครื่อง**
  1. ครั้งแรกที่ plugin ต่อเข้ามา server สร้างรหัส 6 หลัก แล้วส่งให้ AI บอกคนในแชท ซึ่งเว็บอื่นมองไม่เห็น
  2. คนพิมพ์รหัสใน plugin
  3. plugin เก็บ token ไว้ใน `figma.clientStorage` ครั้งต่อไปต่อได้เลย
- **ใช้ร่วมกับแอป:** ทำแบบเดียวกันในแอปด้วย
- **ที่ทำจริง (F3):**
  - `legacy-node/pairing.mjs` = `server/app/src/pairing.rs` เก็บแค่ SHA-256 ของ token ใน `~/.wridge/plugin-pairing.json` ไฟล์เดียวใช้ร่วมกันทั้ง Rust, Node และ npm (เทสใช้ `WRIDGE_PAIRING_FILE`)
  - หน้าต่างที่ยังไม่จับคู่รอแยกไว้: ไม่ได้รับคำสั่ง ไม่นับเป็นไฟล์ที่เปิด ส่งได้แค่ hello กับรหัส
  - รหัสอยู่ได้ 10 นาที ผิด 5 ครั้งล็อก 1 นาที แล้วล็อกนานขึ้นเท่าตัวทุกรอบจนถึง 1 ชั่วโมง จับคู่สำเร็จแล้วเริ่มนับใหม่
  - รหัสโชว์ใน error ที่ AI ได้, `/api/status` (`pairing`), ป้ายบนหน้า 3156, หน้าต่างแอป และ log
  - plugin เก่าที่ไม่มีช่องใส่รหัสต่อ server ใหม่ไม่ได้ ข้อความบอกให้อัปเดต / plugin ใหม่ต่อ server เก่าได้ (token ถูกเมิน)
  - คนที่ใช้แอปอยู่ต้องจับคู่ 1 ครั้งหลังอัปเดตเป็น 1.11.0
- **ของเดิมที่ยังใช้ต่อ:**
  - bind แค่ `127.0.0.1`
  - เช็ก Host / Origin ฝั่ง HTTP
  - กันเขียนไฟล์นอกโปรเจกต์
  - เช็กชื่อไฟล์ Figma ก่อนเขียน

## แพ็กเกจ
- **โฟลเดอร์ใหม่ `packages/frontend/`:**
  - `entry.mjs`: MCP ผ่าน stdio + ศูนย์กลาง/ส่งต่อ + คำสั่ง `plugin`, `status`
  - script build ที่ประกอบแพ็กเกจจากของเดิม: โมดูลที่ใช้จาก `legacy-node/`, plugin ที่ build แล้ว, skill 18 ตัวที่ตัดส่วนแยกรุ่นแล้ว, และ guide รุ่น frontend
- **package.json:**
  - `bin: wridge`
  - `engines: node >=20`
  - dependencies: `@modelcontextprotocol/sdk`, `ws`, `zod`, `elkjs`, `pdf-lib` (เท่าที่โมดูลที่ใส่ใช้จริง)
- **ขนาดคาด:** ราว 2–4 MB
- **เวอร์ชัน:** ใช้เลขเดียวกับแอป (เช่น 1.11.0) ออกพร้อมกัน
- **License:** เพิ่มข้อความว่า "ติดตั้งผ่าน npm/npx ได้" ข้อห้ามแก้และห้ามแจกต่อยังอยู่เหมือนเดิม ส่วนโค้ด JS อ่านได้ (repo เป็น public อยู่แล้ว)
- **README:** ภาษาอังกฤษเป็นหลัก
  - วิธีใส่ใน Claude Code / Cursor / VS Code / Claude Desktop
  - ลง plugin
  - จับคู่
  - แก้ปัญหาที่พบบ่อย
- **npm publish:** คุณกดเองด้วยบัญชี npm ของคุณ (มี 2FA) ผมเตรียมแพ็กเกจและเทสด้วย `npm pack` ให้

## การทดสอบ
- **unit test:** ใช้ชุดเดิมของ legacy-node สำหรับโมดูลที่ใส่ (codegen, figjam, motion, skills) และ parity Node/Rust ต้องผ่านเหมือนเดิม
- **แพ็กเกจจริง:** `npm pack` → ติดตั้งในโฟลเดอร์ว่าง → เปิดผ่าน Claude Code
  - ต้องเห็นเครื่องมือเฉพาะชุด frontend
  - `get_skill` ต้องมี 18 ตัว
  - ต้องไม่มีคำว่า `code_graph` หลงอยู่ใน skill และ guide
- **กับ Figma จริง (Windows):**
  - ต่อ plugin
  - จับคู่
  - `design_map`, สร้างกรอบ, `get_tokens` ในไฟล์ utils
- **ศูนย์กลาง:** ทดสอบทั้งกรณี AI สองตัวพร้อมกัน, ปิดตัวแรกแล้วตัวที่สองต้องขึ้นแทน, และเปิดแอป wridge อยู่ด้วย
- **Linux:** ใช้ home server (Ubuntu) เทสติดตั้งและ MCP handshake ไม่มี Figma ในเครื่องนั้น
- **Mac:** ไม่มีเครื่องทดสอบ อาศัยว่า Node ใช้ได้ทุกระบบ ต้องระวังเรื่อง path และตัด `folder-picker.ps1` ที่ใช้ได้แค่ Windows ออก
  - ถ้ามีเพื่อนใช้ Mac ช่วยลองได้จะดีมาก

## แผนงาน (หยุดให้ดูทุกระยะ ⏸)
| ระยะ | งาน | ได้อะไร |
|---|---|---|
| F1 แยก engine | แยกเครื่องมือแอปออกจาก `tools.mjs`, เพิ่ม profile `frontend`, ใส่เครื่องหมายแยกรุ่นใน skill และ AI_GUIDE | แอปทำงานเหมือนเดิม และ parity ผ่าน |
| F2 แพ็กเกจ | `packages/frontend`: entry, ศูนย์กลาง/ส่งต่อ, build, README, หน้า localhost แบบย่อ | `npm pack` แล้วใช้กับ Claude Code บนเครื่องนี้ได้ |
| F3 จับคู่ | ระบบรหัสจับคู่ใน server ทั้ง Node และ Rust และใน plugin | แอปกับ npm ปลอดภัยเท่ากัน |
| ~~F4 plugin สาธารณะ~~ | ไม่ทำ: ไม่ขึ้น Figma Community (ตัดสิน 2026-12-16) | plugin แจกผ่าน `npx @warayut/wridge plugin` อย่างเดียว |
| F5 ออกของ | เทส Linux, ออกพร้อมแอป 1.11.0 | ⏸ คุณกด `npm publish` และ Publish release |

**ภายหลัง**
- code graph + project memory ในแพ็กเกจ (ต้องใช้ Node 22.13 ขึ้นไป)
- แยกไฟล์ต่อ session ในรุ่น npm: ตอนนี้แยกได้แค่ใน Rust (`session.rs`) ถ้าศูนย์กลางเป็น Node AI ทุกตัวใช้ไฟล์ที่ active ร่วมกัน (ถ้าแอปเปิดอยู่จะได้การแยกของแอป)
- หน้า Motion ในรุ่น npm (ต้องมีวิธีเลือกโฟลเดอร์ที่ไม่พึ่ง Windows)
- เพิ่มหน้า Mac/Linux บนเว็บ wridge

## ตัดสินแล้ว (2026-12-16)
1. ชื่อแพ็กเกจ ~~`wridge-frontend`~~ → ~~`wridge`~~ → **`@warayut/wridge`** (2026-12-16: npm ไม่รับ `wridge` เพราะคล้าย `write` ชื่อคำสั่งยังเป็น `wridge`)
2. skill 18 ตัวตามตาราง (ไม่ใส่ seo, code-review)
3. ไม่ใส่ code graph / project memory ใน v1
4. plugin: ทาง 1 (แนบไปกับแพ็กเกจ, import เอง — Windows/Mac) ~~แล้วค่อยขึ้น Figma Community~~ → ดูข้อ 10
5. ทำระบบรหัสจับคู่ก่อนแจก
6. ที่อยู่: repo เดิม โฟลเดอร์ `packages/frontend/` (มีแค่ entry + build + README; ของจริงหยิบจาก legacy-node / figma-plugin / skills ตอน build; dist ไม่เข้า git; เวอร์ชันอ่านจากแอป)
7. publish: ผมเตรียม + `--dry-run` + ลอง `npm pack` จริง; คุณกด `npm publish` ด้วยบัญชีตัวเอง (2FA); อีเมลบัญชี npm จะโชว์ในข้อมูลแพ็กเกจ
8. หน้า localhost แบบย่อ (หน้าควบคุม, Skills, Motion, ตั้งค่า plugin) อยู่ใน F2
9. ทำต่อถึง F3 รวดเดียว แล้วหยุดก่อน F4
10. ไม่ขึ้น Figma Community: ตัด F4 ออก plugin แจกผ่าน `npx @warayut/wridge plugin` แล้ว import เองในแอป Figma (Windows/Mac) อย่างเดียว ใช้ Figma บนเว็บและ Linux ไม่ได้ ยังคง `enablePrivatePluginApi` ไว้ (2026-12-16)
