import {useEffect,useRef} from 'react'
import {useLocation} from 'react-router-dom'
import {trackMeta} from '../services/metaPixel.js'
import {metaTicketParams} from '../utils/metaFunnel.js'

export default function useMetaFunnelView(name, contentId, total, quantity) {
  const {key}=useLocation()
  const trackedVisit=useRef(null)
  useEffect(()=>{
    if (!contentId) return
    const visit=key+':'+contentId
    const params=name==='ViewContent'
      ?{content_ids:[String(contentId)],content_type:'product'}
      :metaTicketParams(contentId,total,quantity)
    if (!params) return
    const send=()=>{
      if (trackedVisit.current!==visit && trackMeta(name,params)) trackedVisit.current=visit
    }
    send()
    window.addEventListener('cookie-consent',send)
    return ()=>window.removeEventListener('cookie-consent',send)
  },[name,key,contentId,total,quantity])
}
