import { useState, useSyncExternalStore } from 'react'
import { defineMessages } from '../../shared/i18n.ts'
import { IN_APP } from '../appMode.ts'
import { loadComputer, parseComputer, saveComputer } from '../computer.ts'
import { useMessages } from '../i18n.ts'
import { offline, offlineSupported, SYNC_STAGES } from '../offline.ts'
import { saveJson } from '../saveFile.ts'
import { IssueList } from './IssueList.tsx'

const M = defineMessages({
  'zh-Hant': {
    appTitle: '同步到電腦', appHint: '單字和複習都存在這支手機，不連電腦也能用。要和電腦同步時，填入電腦的 Tailscale 網址，兩邊都要連上 Tailscale。',
    address: '電腦的網址', connect: '儲存並同步', badAddress: '這不是能用的網址。要用 https 開頭的 Tailscale 網址。',
    never: '還沒有和電腦同步過。', sameComputer: '之後只能換成同一台電腦的新網址，不能換成另一個卡庫。',
    blocked: (n: number) => `有 ${n} 筆題目或文法等內容只在這支手機上，同步送不過去。為了不弄丟，這次沒有同步。請在電腦匯入同一個檔案，再同步一次。`,
    title: '離線使用',
    off: '把卡庫存到這台裝置。電腦關著也能複習和新增單字，連得到電腦時自動同步。iPhone 請先加入主畫面，再從主畫面打開 Noema 來設定。',
    unsupported: '這個網址不能離線使用：要用 HTTPS（Tailscale 的網址）打開建置好的版本。',
    enable: '在這台裝置打開', enabling: '下載中…',
    failed: '沒有設定成功。請確認電腦開著，再試一次。',
    synced: (when: string) => `上次同步：${when}`,
    pending: (n: number) => `${n} 筆還沒同步`, clean: '全部已同步',
    persisted: '瀏覽器會保留這些資料。', notPersisted: '瀏覽器空間不足時可能清掉這些資料，記得常同步。',
    stages: { send: (n: number) => (n ? `送出 ${n} 筆紀錄` : '檢查更新'), download: () => '下載更新', save: () => '存到這台裝置' },
    sync: '立即同步', syncing: '同步中…', download: '下載沒同步的紀錄', remove: '移除離線資料',
    removeBlocked: '還有紀錄沒同步。先同步，或先下載一份再移除。',
    offline: '離線', waiting: (n: number) => `${n} 筆待同步`, rejected: '電腦沒有接受這些紀錄，它們還留在這台裝置。',
    version: '這台裝置的 Noema 和電腦版本不同，請更新後再同步。', update: '更新並重新載入',
  },
  en: {
    appTitle: 'Sync with computer', appHint: "Words and reviews are stored on this phone and work without a computer. To sync, enter your computer's Tailscale address; both devices must be on Tailscale.",
    address: 'Computer address', connect: 'Save and sync', badAddress: 'That address will not work. Use the Tailscale address that starts with https.',
    never: 'Not synced with a computer yet.', sameComputer: 'Later, only change this to a new address of the same computer, not to a different library.',
    blocked: (n: number) => `${n} item${n === 1 ? '' : 's'} such as questions or grammar exist only on this phone and cannot be sent. Nothing was synced, so nothing is lost. Import the same file on the computer, then sync again.`,
    title: 'Offline use',
    off: 'Keep your library on this device. Review and add words while the computer is off; changes sync when it is reachable. On iPhone, add Noema to the Home Screen first and set this up from there.',
    unsupported: 'This address cannot work offline: open the built version over HTTPS (your Tailscale address).',
    enable: 'Turn on for this device', enabling: 'Downloading…',
    failed: 'Setup did not finish. Make sure the computer is on, then try again.',
    synced: (when: string) => `Last synced: ${when}`,
    pending: (n: number) => `${n} change${n === 1 ? '' : 's'} not synced`, clean: 'Everything is synced',
    persisted: 'The browser will keep this data.', notPersisted: 'The browser may clear this data when space runs low, so sync often.',
    stages: { send: (n: number) => (n ? `Sending ${n} change${n === 1 ? '' : 's'}` : 'Checking for updates'), download: () => 'Downloading updates', save: () => 'Saving to this device' },
    sync: 'Sync now', syncing: 'Syncing…', download: 'Download unsynced changes', remove: 'Remove offline data',
    removeBlocked: 'Some changes are not synced. Sync or download them before removing.',
    offline: 'Offline', waiting: (n: number) => `${n} unsynced`, rejected: 'The computer did not accept these changes. They are still on this device.',
    version: 'This device and the computer run different Noema versions. Update before syncing.', update: 'Update and reload',
  },
  id: {
    appTitle: 'Sinkronkan dengan komputer', appHint: 'Kata dan ulasan tersimpan di ponsel ini dan bisa dipakai tanpa komputer. Untuk menyinkronkan, masukkan alamat Tailscale komputer; kedua perangkat harus terhubung ke Tailscale.',
    address: 'Alamat komputer', connect: 'Simpan dan sinkronkan', badAddress: 'Alamat itu tidak bisa dipakai. Gunakan alamat Tailscale yang diawali https.',
    never: 'Belum pernah disinkronkan dengan komputer.', sameComputer: 'Nanti, ganti hanya dengan alamat baru komputer yang sama, bukan koleksi lain.',
    blocked: (n: number) => `${n} item seperti soal atau tata bahasa hanya ada di ponsel ini dan tidak bisa dikirim. Agar tidak hilang, sinkronisasi dibatalkan. Impor berkas yang sama di komputer, lalu sinkronkan lagi.`,
    title: 'Penggunaan luring',
    off: 'Simpan koleksi di perangkat ini. Ulas dan tambah kata saat komputer mati; perubahan disinkronkan saat terhubung. Di iPhone, tambahkan Noema ke Layar Utama dahulu, lalu atur dari sana.',
    unsupported: 'Alamat ini tidak dapat dipakai luring: buka versi build lewat HTTPS (alamat Tailscale).',
    enable: 'Aktifkan di perangkat ini', enabling: 'Mengunduh…',
    failed: 'Pengaturan belum selesai. Pastikan komputer menyala, lalu coba lagi.',
    synced: (when: string) => `Terakhir disinkronkan: ${when}`,
    pending: (n: number) => `${n} perubahan belum disinkronkan`, clean: 'Semua sudah disinkronkan',
    persisted: 'Peramban akan menyimpan data ini.', notPersisted: 'Peramban dapat menghapus data ini saat ruang hampir habis; sering-seringlah menyinkronkan.',
    stages: { send: (n: number) => (n ? `Mengirim ${n} perubahan` : 'Memeriksa pembaruan'), download: () => 'Mengunduh pembaruan', save: () => 'Menyimpan ke perangkat ini' },
    sync: 'Sinkronkan sekarang', syncing: 'Menyinkronkan…', download: 'Unduh yang belum disinkronkan', remove: 'Hapus data luring',
    removeBlocked: 'Ada perubahan yang belum disinkronkan. Sinkronkan atau unduh sebelum menghapus.',
    offline: 'Luring', waiting: (n: number) => `${n} tertunda`, rejected: 'Komputer tidak menerima perubahan ini. Semuanya masih ada di perangkat ini.',
    version: 'Versi Noema di perangkat ini berbeda dari komputer. Perbarui sebelum menyinkronkan.', update: 'Perbarui dan muat ulang',
  },
  ko: {
    appTitle: '컴퓨터와 동기화', appHint: '단어와 복습은 이 휴대폰에 저장되어 컴퓨터 없이도 쓸 수 있습니다. 동기화하려면 컴퓨터의 Tailscale 주소를 입력하세요. 두 기기 모두 Tailscale에 연결되어 있어야 합니다.',
    address: '컴퓨터 주소', connect: '저장하고 동기화', badAddress: '사용할 수 없는 주소입니다. https로 시작하는 Tailscale 주소를 입력하세요.',
    never: '아직 컴퓨터와 동기화한 적이 없습니다.', sameComputer: '나중에는 같은 컴퓨터의 새 주소로만 바꾸세요. 다른 보관함으로 바꾸면 안 됩니다.',
    blocked: (n: number) => `문제나 문법 등 ${n}개는 이 휴대폰에만 있어 보낼 수 없습니다. 잃어버리지 않도록 동기화하지 않았습니다. 컴퓨터에서 같은 파일을 가져온 뒤 다시 동기화하세요.`,
    title: '오프라인 사용',
    off: '카드 보관함을 이 기기에 저장합니다. 컴퓨터가 꺼져 있어도 복습하고 단어를 추가할 수 있으며, 연결되면 자동으로 동기화됩니다. iPhone에서는 먼저 홈 화면에 추가한 뒤 거기서 설정하세요.',
    unsupported: '이 주소에서는 오프라인으로 쓸 수 없습니다. HTTPS(Tailscale 주소)로 빌드된 버전을 여세요.',
    enable: '이 기기에서 켜기', enabling: '다운로드 중…',
    failed: '설정을 마치지 못했습니다. 컴퓨터가 켜져 있는지 확인하고 다시 시도하세요.',
    synced: (when: string) => `마지막 동기화: ${when}`,
    pending: (n: number) => `${n}개가 동기화되지 않음`, clean: '모두 동기화됨',
    persisted: '브라우저가 이 데이터를 보관합니다.', notPersisted: '공간이 부족하면 브라우저가 이 데이터를 지울 수 있으니 자주 동기화하세요.',
    stages: { send: (n: number) => (n ? `기록 ${n}개 보내는 중` : '업데이트 확인 중'), download: () => '업데이트 내려받는 중', save: () => '이 기기에 저장 중' },
    sync: '지금 동기화', syncing: '동기화 중…', download: '동기화되지 않은 기록 내려받기', remove: '오프라인 데이터 삭제',
    removeBlocked: '동기화되지 않은 기록이 있습니다. 먼저 동기화하거나 내려받으세요.',
    offline: '오프라인', waiting: (n: number) => `${n}개 대기`, rejected: '컴퓨터가 이 기록을 받지 않았습니다. 기록은 이 기기에 남아 있습니다.',
    version: '이 기기와 컴퓨터의 Noema 버전이 다릅니다. 업데이트한 뒤 동기화하세요.', update: '업데이트하고 새로고침',
  },
})

const useOffline = () => useSyncExternalStore(offline.subscribe, offline.getStatus)

/** 同步進行到哪一步：真實的階段，不是估計的百分比 */
function SyncProgress() {
  const m = useMessages(M)
  const { stage, pending } = useOffline()
  if (!stage) return null
  const at = SYNC_STAGES.indexOf(stage)
  return (
    <div className="sync-progress">
      <span className="sync-steps" aria-hidden="true">
        {SYNC_STAGES.map((s, i) => <span key={s} className={i < at ? 'done' : i === at ? 'now' : undefined} />)}
      </span>
      <span className="muted small" role="status">{m.stages[stage](pending)}… {at + 1} / {SYNC_STAGES.length}</span>
    </div>
  )
}

/** 手機 App 的設定：填電腦的網址、同步。資料本來就在手機上，沒有打開或移除 */
function AppSyncSettings() {
  const m = useMessages(M)
  const status = useOffline()
  const [address, setAddress] = useState(loadComputer)
  const [bad, setBad] = useState(false)
  const connect = () => {
    const origin = parseComputer(address)
    setBad(!origin)
    if (!origin) return
    saveComputer(origin)
    setAddress(origin)
    void offline.sync()
  }
  return (
    <div className="field">
      <span className="field-label">{m.appTitle}</span>
      <span className="field-hint">{m.appHint}</span>
      <input type="url" inputMode="url" autoCapitalize="off" autoCorrect="off" spellCheck={false} aria-label={m.address}
        placeholder="https://laptop.example.ts.net" value={address} onChange={(e) => setAddress(e.target.value)} />
      <div className="offline-actions">
        <button type="button" disabled={status.syncing || !address.trim()} onClick={connect}>{status.syncing ? m.syncing : m.connect}</button>
      </div>
      {bad && <p className="error-text" role="alert">{m.badAddress}</p>}
      <span role="status">
        {status.syncedAt ? `${status.pending ? m.pending(status.pending) : m.clean} · ${m.synced(new Date(status.syncedAt).toLocaleString())}` : m.never}
        {status.problem === 'unreachable' && loadComputer() && ` · ${m.offline}`}
      </span>
      {status.syncedAt && <span className="field-hint">{m.sameComputer}</span>}
      <SyncProgress />
    </div>
  )
}

/** 設定視窗裡的「離線使用」：打開、同步、下載沒同步的紀錄、移除 */
export function OfflineSettings() {
  return IN_APP ? <AppSyncSettings /> : <WebOfflineSettings />
}

function WebOfflineSettings() {
  const m = useMessages(M)
  const status = useOffline()
  const [busy, setBusy] = useState(false)
  const [failed, setFailed] = useState(false)
  const [saved, setSaved] = useState(false)

  if (!status.enabled) {
    const supported = offlineSupported()
    return (
      <div className="field">
        <span className="field-label">{m.title}</span>
        <span className="field-hint">{supported ? m.off : m.unsupported}</span>
        {supported && (
          <div className="offline-actions">
            <button
              type="button"
              disabled={busy}
              onClick={async () => {
                setBusy(true)
                setFailed(!(await offline.enable()))
                setBusy(false)
              }}
            >
              {busy ? m.enabling : m.enable}
            </button>
          </div>
        )}
        <SyncProgress />
        {failed && <p className="error-text" role="alert">{m.failed}</p>}
      </div>
    )
  }

  const download = () => void saveJson(offline.pendingFile(), 'noema-unsynced.json').then(() => setSaved(true), () => undefined)
  const blocked = status.pending > 0 && !saved
  return (
    <div className="field">
      <span className="field-label">{m.title}</span>
      <span role="status">
        {status.pending ? m.pending(status.pending) : m.clean}
        {status.syncedAt && ` · ${m.synced(new Date(status.syncedAt).toLocaleString())}`}
      </span>
      <span className="field-hint">{status.persisted ? m.persisted : m.notPersisted}</span>
      <SyncProgress />
      <div className="offline-actions">
        <button type="button" disabled={status.syncing} onClick={() => void offline.sync()}>
          {status.syncing ? m.syncing : m.sync}
        </button>
        {status.pending > 0 && <button type="button" onClick={download}>{m.download}</button>}
        <button type="button" disabled={blocked || status.syncing} onClick={() => void offline.disable()}>{m.remove}</button>
      </div>
      {blocked && <span className="field-hint">{m.removeBlocked}</span>}
    </div>
  )
}

/** 頂部列（桌面是側欄）的同步狀態：離線、有紀錄沒送出，或這次同步比較久時才出現，按一下就同步 */
export function OfflineBadge() {
  const m = useMessages(M)
  const status = useOffline()
  // App 沒設定電腦時不用提醒：本來就是獨立使用
  if (!status.enabled || (IN_APP && !loadComputer())) return null
  const { stage } = status
  if (status.slow && stage) return <span className="offline-badge muted" role="status">{m.stages[stage](status.pending)}…</span>
  if (!status.pending && status.problem !== 'unreachable') return null
  const text = [status.problem === 'unreachable' && m.offline, status.pending > 0 && m.waiting(status.pending)].filter(Boolean).join(' · ')
  return (
    <button type="button" className="link offline-badge" title={m.sync} disabled={status.syncing} onClick={() => void offline.sync()}>
      {status.syncing ? m.syncing : text}
    </button>
  )
}

/** 電腦拒絕這些紀錄或版本不同：要使用者處理，才用警示 */
export function OfflineAlert() {
  const m = useMessages(M)
  const status = useOffline()
  if (!status.enabled || !status.problem || status.problem === 'unreachable') return null
  const version = status.problem === 'version'
  return (
    <section role="alert" className="panel error">
      <p>{version ? m.version : status.problem === 'blocked' ? m.blocked(status.blocked ?? 0) : m.rejected}</p>
      {status.message && !version && <p>{status.message}</p>}
      <IssueList issues={status.issues ?? []} />
      {version && !IN_APP
        ? <button onClick={() => void offline.update()}>{m.update}</button>
        : <button disabled={status.syncing} onClick={() => void offline.sync()}>{m.sync}</button>}
    </section>
  )
}
