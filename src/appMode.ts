/** 這份程式是不是包在手機 App 裡（`npm run build:app`；docs/specs/device-sync-spec.md） */
export const IN_APP = import.meta.env.MODE === 'app'
