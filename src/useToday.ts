import { useEffect, useState } from 'react'
import { toDateString } from '../shared/srs.ts'

/** 今天的日期。App 可能開著過夜（手機主畫面打開的尤其是），回到前景時重新看一次。 */
export function useToday(): string {
  const [today, setToday] = useState(() => toDateString(new Date()))
  useEffect(() => {
    const check = () => setToday(toDateString(new Date()))
    document.addEventListener('visibilitychange', check)
    window.addEventListener('focus', check)
    return () => {
      document.removeEventListener('visibilitychange', check)
      window.removeEventListener('focus', check)
    }
  }, [])
  return today
}
