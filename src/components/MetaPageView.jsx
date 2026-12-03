import { useEffect, useRef } from 'react'
import { useLocation } from 'react-router-dom'
import { syncMetaConsent, trackMeta } from '../services/metaPixel.js'
import { syncMetaPurchaseConsent } from '../services/metaPurchase.js'

export default function MetaPageView() {
  const { pathname, search } = useLocation()
  const visit = useRef(null)

  useEffect(() => {
    if (visit.current?.pathname !== pathname) visit.current = { pathname, sent: false }

    function checkConsent() {
      syncMetaConsent()
      syncMetaPurchaseConsent()
      if (!visit.current.sent) visit.current.sent = trackMeta('PageView')
    }

    function otherTabChanged(event) {
      if (!event.key || event.key === 'ingressos_cookies') checkConsent()
    }

    checkConsent()
    window.addEventListener('cookie-consent', checkConsent)
    window.addEventListener('storage', otherTabChanged)
    return () => {
      window.removeEventListener('cookie-consent', checkConsent)
      window.removeEventListener('storage', otherTabChanged)
    }
  }, [pathname, search])

  return null
}
