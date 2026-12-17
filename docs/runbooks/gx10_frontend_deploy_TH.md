# วิธีอัพ Frontend (TuneLab) ขึ้น gx10

คู่มือสำหรับอัพโค้ดใน `frontend/` ขึ้นเครื่อง gx10 แบบปกติ (หลังทำ cutover
ตาม [`gx10_monorepo_cutover.md`](./gx10_monorepo_cutover.md) แล้ว)
ใช้เวลาประมาณ 5–10 นาที หน้าเว็บดับแค่ ~10 วินาทีตอนสลับ container

> **ก่อนเริ่ม:** gx10 เป็นเครื่องที่หลายทีมใช้ร่วมกัน แตะเฉพาะ container
> `slm-frontend` เท่านั้น ห้ามยุ่งกับ container ของทีมอื่น

---

## ภาพรวม

```
เครื่องเรา (Mac)                         gx10
─────────────────                       ───────────────────────────────
1. test / lint / build                  3. git fetch + checkout dev
2. PR → merge เข้า dev       ──────►     4. docker build image ใหม่
                                        5. สลับ container slm-frontend
                                        6. ตรวจสอบ (curl + browser)
                                        7. pin image ใน env file
```

ส่วนที่ **ไม่ถูกแตะ**: Keycloak, Postgres ของ Keycloak (user ทั้งหมดอยู่ในนั้น),
backend (`slm-api`, `slm-worker`, ...) และ ngrok

> **สำคัญ:** ขั้นที่ 1–7 อัพแค่ตัวเว็บ (container `slm-frontend`) เท่านั้น
> ถ้า PR แก้ไฟล์ใน `frontend/docker/keycloak/` (ตั้งค่า realm หรือหน้าล็อกอิน/หน้าบัญชีของ Keycloak)
> ของพวกนั้น**จะไม่ขึ้น**จนกว่าจะทำ [ส่วนเสริม: อัพ realm / theme ของ Keycloak](#ส่วนเสริม--อัพ-realm--theme-ของ-keycloak)
> (เคยเกิดแล้ว: DEF-002 ลิงก์ลืมรหัสผ่าน และเมนูหน้าบัญชีภาษาไทย merge แล้วแต่ไม่ขึ้นบนเครื่องจริง)

---

## ขั้นที่ 1 — ตรวจบนเครื่องเราก่อน

```bash
cd frontend
npm test          # ต้องผ่านทั้งหมด
npm run lint
npm run build     # prebuild จะเช็ค env + i18n ให้ด้วย
```

ถ้าอะไรไม่ผ่าน **หยุด** แก้ก่อน อย่าอัพของที่พังขึ้นเครื่องจริง

## ขั้นที่ 2 — merge เข้า `dev` บน GitHub

ปกติให้ deploy จาก `dev` เท่านั้น: เปิด PR → review → merge เข้า `dev` ก่อน

```bash
git fetch origin
git log --oneline -1 origin/dev     # จด commit SHA ไว้ ใช้เทียบบน gx10
```

gx10 ดึงโค้ดจาก GitHub ไม่ได้ดึงจากเครื่องเรา ดังนั้นโค้ดต้องอยู่บน GitHub ก่อนเสมอ

> **ข้อยกเว้น (เช่นทดสอบ UAT ก่อน merge):** deploy จาก feature branch ได้
> ต้อง `git push origin <ชื่อ-branch>` ก่อน และ**ต้องกลับ `dev` บน gx10 ทันทีหลัง deploy**
> (ดูท้ายขั้นที่ 7) เพราะโฟลเดอร์นี้ใช้ deploy backend ด้วย ถ้าค้างอยู่บน feature branch
> แล้วมีคนสร้าง `slm-api` / `slm-worker` ใหม่ จะได้ backend ที่ยังไม่ผ่าน review ขึ้นไปด้วย

## ขั้นที่ 3 — เข้า gx10 และดึงโค้ด

เข้าผ่าน Tailscale (ต้องเปิด Tailscale บน Mac ก่อน — เช็ค IP ด้วย `tailscale status`
แถวที่ขึ้นต้นด้วย `gx10-...`)

ค่า Host / HostName / User อยู่ในไฟล์ `docs/tailscaleData.txt` (local-only, ถูก gitignore ไว้)
แนะนำให้ใส่ลง `~/.ssh/config` ครั้งเดียว แล้วต่อไปพิมพ์แค่ `ssh gx10`:

```
Host gx10
  HostName <gx10-tailscale-ip>
  User <user>
  IdentityFile ~/.ssh/id_ed25519_gx10
  IdentitiesOnly yes
```

> ถ้าเจอ `Permission denied (publickey,password)` แปลว่าเจ้าของเครื่องยังไม่ได้เพิ่ม
> public key ของเรา (`~/.ssh/id_ed25519_gx10.pub`) ลงใน `~/.ssh/authorized_keys`
> ของ user นั้นบน gx10 — ต้องส่ง public key ให้เขาเพิ่มให้ (ส่งได้เฉพาะไฟล์ `.pub`
> ห้ามส่งไฟล์ที่ไม่มี `.pub` เด็ดขาด นั่นคือ private key)

> key `id_ed25519_gx10` มี passphrase — ใส่ลง ssh-agent + Keychain ครั้งเดียว
> จะได้ไม่ต้องพิมพ์ทุกครั้ง (และให้ script / Claude ใช้ ssh ได้):
> `ssh-add --apple-use-keychain ~/.ssh/id_ed25519_gx10`
> (หลัง restart เครื่อง ถ้า `ssh-add -l` ว่าง ให้รันคำสั่งนี้อีกรอบ)

```bash
ssh gx10
cd ~/slm-finetune-platform-dem

git status -sb        # ควรมีแค่ไฟล์ untracked ของเครื่องนั้น ถ้ามีไฟล์ถูกแก้ = หยุดถามก่อน
git branch --show-current                                   # จดไว้ ใช้ตอน rollback
docker inspect slm-frontend --format '{{.Config.Image}}'    # จด image เดิมไว้ ใช้ตอน rollback

git fetch origin
git checkout dev       # ข้อยกเว้น: ใช้ <ชื่อ-branch> แทน
git pull --ff-only
git log --oneline -1   # SHA ต้องตรงกับขั้นที่ 2
```

> ถ้า `git pull --ff-only` fail (branch ถูก force-push / rebase) และ `git status -sb`
> ด้านบนสะอาด ให้ใช้ `git reset --hard origin/<branch-ที่-checkout>` แทน
> ถ้า `git status` มีไฟล์ถูกแก้ **ห้าม reset** หยุดถามเจ้าของเครื่องก่อน

> **ข้อควรรู้:** การ `git checkout` เปลี่ยนไฟล์ทั้ง repo รวมถึง backend ด้วย
> แต่ container backend ไม่ restart เอง จึงไม่กระทบระบบที่รันอยู่
> ถ้า branch มีการแก้ backend ด้วย ต้องอัพ backend แยกต่างหาก (ไม่อยู่ในคู่มือนี้)
> เช็คได้ด้วย `git diff --stat origin/dev...HEAD -- . ':!frontend'` ถ้าว่าง = แก้แค่ frontend

เช็คด้วยว่ามีการแก้ Keycloak ตั้งแต่ deploy ครั้งก่อนไหม (ใช้ SHA จากชื่อ image เดิม):

```bash
OLD=$(docker inspect slm-frontend --format '{{.Config.Image}}' | sed -n 's/.*mono-//p')
[ -n "$OLD" ] && git diff --stat $OLD..HEAD -- frontend/docker/keycloak
```

ถ้ามีไฟล์ขึ้นมา (หรือ `OLD` ว่างเพราะ image เดิมไม่ใช่ `mono-...`) → หลังขั้นที่ 7 ต้องทำ
[ส่วนเสริม: อัพ realm / theme ของ Keycloak](#ส่วนเสริม--อัพ-realm--theme-ของ-keycloak) ต่อ

## ขั้นที่ 4 — build image ใหม่

```bash
SHA=$(git rev-parse --short HEAD)
PREV=$(docker inspect slm-frontend --format '{{.Config.Image}}')

docker build -t slm-frontend:mono-$SHA \
  --build-arg PREVIOUS_IMAGE=$PREV \
  frontend/
```

- `PREVIOUS_IMAGE` ทำให้ไฟล์ JS ชุดเก่ายังอยู่ใน image ใหม่ คนที่เปิดแท็บค้างไว้จะไม่เจอหน้าขาว
- build บน gx10 เลย เพราะ gx10 เป็น ARM64 (build จาก Mac แล้วส่งไปไม่จำเป็น)
- ช่วงนี้เว็บยังทำงานปกติ ยังไม่มีอะไรดับ

## ขั้นที่ 5 — สลับ container (เว็บดับ ~10 วินาที)

```bash
cd ~/slm-finetune-platform-dem/frontend
SHA=$(git rev-parse --short HEAD)    # คำนวณใหม่ เผื่อ SSH หลุดแล้วตัวแปรจากขั้นที่ 4 หาย
docker image inspect slm-frontend:mono-$SHA >/dev/null && \
FRONTEND_IMAGE=slm-frontend:mono-$SHA docker compose \
  --env-file ~/.tunelab-main-auth.env \
  -f docker-compose.production.yml -f docker-compose.gx10-live.yml \
  up -d --no-deps frontend
```

- ถ้าขึ้น `No such image` = ยังไม่ได้ build image ของ SHA นี้ กลับไปทำขั้นที่ 4 (container เดิมไม่ถูกแตะ)
- `--no-deps` = สร้างใหม่เฉพาะ `frontend` ไม่แตะ Keycloak / Postgres
- `FRONTEND_IMAGE=...` หน้าคำสั่งมีผลแค่คำสั่งนี้ (ขั้นที่ 7 จะทำให้ถาวร)

## ขั้นที่ 6 — ตรวจสอบ

```bash
docker ps --filter name=slm-frontend --format '{{.Image}} {{.Status}}'   # ต้องเป็น mono-<SHA> ใหม่
curl -s -o /dev/null -w '%{http_code}\n' http://127.0.0.1:8082/                     # 200
curl -s -o /dev/null -w '%{http_code}\n' http://127.0.0.1:8082/ready                # 200
curl -s -o /dev/null -w '%{http_code}\n' http://127.0.0.1:8082/auth/realms/tunelab  # 200
```

แล้วเปิดเว็บผ่าน URL ngrok ใน browser:
1. login ผ่าน Keycloak ได้
2. เปิดหน้า Projects ได้
3. เปิด log ของ training สักตัว (WebSocket ทำงาน)
4. ไปที่ **ตั้งค่า → จัดการบัญชี** ต้องเปิดหน้าบัญชีของ Keycloak ได้ (ไม่ขึ้น "ไม่สามารถเชื่อมต่อระบบบัญชีได้" — DEF-044)
5. ดูว่าสิ่งที่เพิ่งแก้ขึ้นจริง (กด Ctrl+Shift+R / Cmd+Shift+R เพื่อล้าง cache)

ถ้าข้อไหนพัง → ไปที่ **Rollback** ด้านล่างทันที

## ขั้นที่ 7 — pin image ใน env file (ห้ามข้าม)

ถ้าข้ามขั้นนี้ ครั้งหน้าที่ใครรัน `docker compose up` ธรรมดา ระบบจะดึง image เก่ากลับมาเงียบ ๆ

```bash
cd ~/slm-finetune-platform-dem
SHA=$(git rev-parse --short HEAD)
cp ~/.tunelab-main-auth.env ~/.tunelab-main-auth.env.bak-$(date +%Y%m%d-%H%M)
sed -i "s|^FRONTEND_IMAGE=.*|FRONTEND_IMAGE=slm-frontend:mono-$SHA|" ~/.tunelab-main-auth.env
grep '^FRONTEND_IMAGE=' ~/.tunelab-main-auth.env
```

> ไฟล์ `~/.tunelab-main-auth.env` มีความลับ (secret) อยู่ข้างใน
> **ห้าม `cat` ห้ามเปิดดูทั้งไฟล์ ห้าม copy ออกจากเครื่อง** ใช้ `grep` บรรทัดเดียวพอ

**ถ้า deploy จาก feature branch (ข้อยกเว้นในขั้นที่ 2)** — กลับ `dev` ทันที
container `slm-frontend` ไม่กระทบ เพราะใช้ image ที่ build ไว้แล้ว:

```bash
git checkout dev && git pull --ff-only
git branch --show-current     # ต้องเป็น dev
```

---

## ส่วนเสริม — อัพ realm / theme ของ Keycloak

ทำเฉพาะเมื่อ PR แก้ `frontend/docker/keycloak/` (ดูวิธีเช็คท้ายขั้นที่ 3)
ไฟล์ในโฟลเดอร์นั้นมี 2 แบบ และขึ้นเครื่องจริงคนละวิธี:

| ไฟล์ | ตัวอย่าง | ขึ้นเครื่องจริงยังไง |
|---|---|---|
| `themes/tunelab/**` | หน้าล็อกอิน, ข้อความไทยในหน้าบัญชี | Keycloak อ่านจากโฟลเดอร์ที่ mount ไว้ แล้ว **restart Keycloak** |
| `tunelab-realm.json` | `resetPasswordAllowed`, `accountTheme`, SMTP | **ไม่ขึ้นเอง** — `--import-realm` ข้าม realm ที่มีอยู่แล้ว ต้องตั้งค่าใน realm ที่รันอยู่ (ข้อ C) |

> Keycloak ดับประมาณ 30 วินาทีตอน restart — ระหว่างนั้นล็อกอินใหม่ไม่ได้
> แต่ user และ session ไม่หาย (อยู่ใน volume `tunelab-main_auth-postgres`)

### A. เช็คว่า Keycloak อ่าน theme จากโฟลเดอร์ไหน

```bash
docker inspect tunelab-main-keycloak-1 \
  --format '{{range .Mounts}}{{.Source}} -> {{.Destination}}{{"\n"}}{{end}}'
```

- ถ้า source เป็น `~/slm-finetune-platform-dem/frontend/docker/keycloak/...` → ข้ามไปข้อ B
- ถ้ายังเป็น `~/slm-frontend-src/724e550/...` (โฟลเดอร์เก่า) → theme ใหม่จาก repo
  จะไม่มีวันขึ้น ต้องย้าย Keycloak มาอ่านจาก repo ก่อน ทำ 2 ขั้นตามลำดับ:

**A1. backup ฐานข้อมูล Keycloak ก่อนเสมอ** — ขั้น A2 สร้าง container Keycloak + Postgres ใหม่
และ user ทั้งหมดอยู่ในฐานนี้ (`scripts/backup.sh` ไม่ครอบคลุมฐานนี้ ต้องใช้คำสั่งด้านล่าง)

```bash
DUMP=~/tunelab_auth-$(date +%F-%H%M).dump
(umask 077; docker exec tunelab-main-postgres-1 \
  sh -c 'pg_dump -U "$POSTGRES_USER" -Fc "$POSTGRES_DB"' > "$DUMP")

# ตรวจไฟล์: ต้องไม่เป็น 0 byte และต้องขึ้น "backup OK" (อ่านได้ครบทั้งไฟล์)
ls -lh "$DUMP"
docker exec -i tunelab-main-postgres-1 pg_restore -f /dev/null < "$DUMP" \
  && echo "backup OK" || echo "backup เสีย - ห้ามทำต่อ"
```

ถ้าไม่ขึ้น `backup OK` **หยุด อย่าทำ A2** และจดชื่อไฟล์ไว้ใช้ตอน rollback
(ไฟล์นี้มี password hash ของ user ทุกคน — ห้าม commit หรือส่งต่อ)

**A2. ย้าย Keycloak** ตามคำสั่งในหัวข้อ
*"Later, optional: move Keycloak + its Postgres onto the repo path"* ใน
[`gx10_monorepo_cutover.md`](./gx10_monorepo_cutover.md)
คำสั่งนั้นสร้าง Keycloak ใหม่จาก repo อยู่แล้ว ทำเสร็จแล้วข้ามข้อ B ไปข้อ C ได้เลย

### B. restart Keycloak ให้โหลด theme ใหม่

gx10 ต้องอยู่บน `dev` ที่มีโค้ดใหม่แล้ว (ขั้นที่ 3) เพราะ Keycloak อ่านไฟล์จาก repo โดยตรง

```bash
docker restart tunelab-main-keycloak-1
docker logs --since 2m tunelab-main-keycloak-1 2>&1 | grep -iE 'started|error' | tail -5
curl -s -o /dev/null -w '%{http_code}\n' http://127.0.0.1:8082/auth/realms/tunelab   # 200
```

> ใช้ `docker restart` กับ container ตรง ๆ ไม่ใช่ `docker compose up` แบบไม่ระบุ service
> (กันไม่ให้ Postgres ถูกสร้างใหม่โดยไม่ตั้งใจ)

### C. ตั้งค่า realm ที่เปลี่ยนใน `tunelab-realm.json`

ดูว่าเปลี่ยนอะไรด้วย `git diff $OLD..HEAD -- frontend/docker/keycloak/tunelab-realm.json`
แล้วตั้งค่าเฉพาะ key ที่เปลี่ยน ผ่าน `kcadm.sh` ใน container
(คำสั่งแรกจะถาม password ของ admin — **พิมพ์เอง ห้ามใส่ลงในคำสั่งหรือไฟล์**):

```bash
docker exec -it tunelab-main-keycloak-1 /opt/keycloak/bin/kcadm.sh config credentials \
  --server http://localhost:8080/auth --realm master --user admin

# ตัวอย่าง: ค่าที่ PR DEF-002 และ DEF-001 (หน้าบัญชีภาษาไทย) เพิ่มไว้
docker exec tunelab-main-keycloak-1 /opt/keycloak/bin/kcadm.sh update realms/tunelab \
  -s resetPasswordAllowed=true -s accountTheme=tunelab

# ตรวจว่าค่าเข้าแล้ว
docker exec tunelab-main-keycloak-1 /opt/keycloak/bin/kcadm.sh get realms/tunelab \
  --fields resetPasswordAllowed,loginTheme,accountTheme
```

- ใช้ `update ... -s key=value` ทีละ key เท่านั้น **ห้าม import ทั้งไฟล์ทับ / ห้ามลบ realm แล้วสร้างใหม่**
  (user ทั้งหมดอยู่ใน realm นี้)
- SMTP (อีเมลรีเซ็ตรหัสผ่าน) มี password — ตั้งใน Admin Console
  (`/auth/admin` → realm `tunelab` → Realm settings → Email) ไม่ใส่ผ่าน command line
  ถ้ายังไม่ตั้ง SMTP ลิงก์ "ลืมรหัสผ่าน" จะขึ้น แต่ส่งอีเมลไม่ได้

### D. ตรวจในเบราว์เซอร์

1. หน้าล็อกอินมีลิงก์ "ลืมรหัสผ่าน" (ถ้า PR แก้ `resetPasswordAllowed`)
2. ตั้งค่า → จัดการบัญชี → เมนูหน้าบัญชีเป็นภาษาไทย (ถ้า PR แก้ theme หน้าบัญชี)
3. ล็อกอินด้วย user เดิมได้ (ยืนยันว่า user ไม่หาย)

### Rollback ของส่วนเสริม

- theme: `git checkout <SHA-เดิม> -- frontend/docker/keycloak/themes` แล้ว `docker restart tunelab-main-keycloak-1`
  (เสร็จแล้ว `git checkout dev -- frontend/docker/keycloak/themes` ให้ repo กลับตรงกับ `dev`)
  **ใช้ได้เฉพาะหลังย้าย mount มาที่ repo แล้ว (ข้อ A)** ถ้า Keycloak ยัง mount จาก `~/slm-frontend-src/` คำสั่งนี้ไม่มีผล
- realm: ใช้ `kcadm.sh update realms/tunelab -s key=<ค่าเดิม>` ค่าเดิมดูได้จาก `git show <SHA-เดิม>:frontend/docker/keycloak/tunelab-realm.json`
- ฐานข้อมูล: ใช้เฉพาะเมื่อ user หายหรือข้อมูลพังหลังทำข้อ A **ข้อมูลทุกอย่างจะกลับไปเป็นตอน backup**
  (user ที่สมัครหรือเปลี่ยนรหัสผ่านหลังจากนั้นจะหาย) ต้องหยุด Keycloak ก่อน restore:

  ```bash
  DUMP=~/tunelab_auth-<วันที่-เวลา>.dump     # ไฟล์จากข้อ A1
  docker stop tunelab-main-keycloak-1
  docker exec -i tunelab-main-postgres-1 sh -c \
    'pg_restore -U "$POSTGRES_USER" -d "$POSTGRES_DB" --clean --if-exists --single-transaction' \
    < "$DUMP" && echo "restore OK"
  docker start tunelab-main-keycloak-1
  ```

  ถ้าไม่ขึ้น `restore OK` ฐานข้อมูลจะยังเป็นแบบก่อนสั่ง restore (`--single-transaction` ยกเลิกให้ทั้งหมด)
  เสร็จแล้วตรวจตามข้อ D อีกครั้ง

---

## Rollback (~10 วินาที)

ใช้ image เดิมที่จดไว้ในขั้นที่ 3:

```bash
cd ~/slm-finetune-platform-dem/frontend
FRONTEND_IMAGE=<image-เดิม> docker compose \
  --env-file ~/.tunelab-main-auth.env \
  -f docker-compose.production.yml -f docker-compose.gx10-live.yml \
  up -d --no-deps frontend

# ถ้าทำขั้นที่ 7 ไปแล้ว ให้แก้ env file กลับด้วย
sed -i "s|^FRONTEND_IMAGE=.*|FRONTEND_IMAGE=<image-เดิม>|" ~/.tunelab-main-auth.env

cd .. && git checkout <branch-เดิม>
```

image เก่ายังอยู่ในเครื่อง (`docker images slm-frontend`) จึง rollback ได้ทันทีไม่ต้อง build ใหม่

---

## ห้ามทำเด็ดขาด

| ห้าม | เพราะ |
|---|---|
| `docker compose down -v` ใน `frontend/` | `-v` ลบ volume = **user ใน Keycloak หายหมด** |
| แก้ `name: tunelab-main` ในไฟล์ compose | ชื่อใหม่ = ฐานข้อมูล Keycloak ว่างเปล่า |
| ลบ `~/slm-frontend-src/` | Keycloak ยัง mount realm/theme จากโฟลเดอร์นั้นอยู่ |
| `docker compose up` โดยไม่ใส่ `--no-deps frontend` | อาจ restart Keycloak / Postgres โดยไม่ตั้งใจ |
| ทิ้ง gx10 ค้างไว้บน feature branch | deploy backend ครั้งหน้าจะได้โค้ดที่ยังไม่ผ่าน review |
| แตะ container ที่ไม่ใช่ของ SLM | เป็นของทีมอื่น |
| เปิด / copy `~/.tunelab-main-auth.env` | มี secret |
| ลบ realm `tunelab` หรือ import ทั้งไฟล์ทับ | user ทั้งหมดอยู่ใน realm นี้ |
| พิมพ์ password ของ Keycloak admin ลงในคำสั่ง | ค้างอยู่ใน shell history |

## ทำความสะอาด image เก่า (ทำนาน ๆ ครั้ง)

```bash
docker images slm-frontend      # เก็บไว้อย่างน้อย 2 ตัวล่าสุดเผื่อ rollback
docker rmi slm-frontend:mono-<sha-เก่ามาก>
```
