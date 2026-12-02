import {scheduledTicketRelease} from '../utils/ticketRelease'
import useTicketReleaseClock from '../hooks/useTicketReleaseClock'
import {mapZoom,mapZoomKey} from '../utils/mapZoom'
import {unitMarkerLabel} from '../utils/unitSelection'
import UnitShoppingList from './UnitShoppingList'
import {calculateFees} from '../utils/fees'
import MapItemsMenu from './MapItemsMenu'
import {markerPosition,moveMarker,nudgeMarker,markerSize,mapCoordinate} from '../utils/mapEditing'
import {unitKind,getReservedCategories} from '../utils/reservedUnits'
import {useCallback,useEffect,useLayoutEffect,useRef,useState} from 'react'
import {rpc} from '../services/remoteData'
import {venueMapUrl} from '../utils/venueMap'
import './CamaroteMap.css'

const labels={available:'Disponível',reserved:'Reservado',sold:'Vendido',blocked:'Bloqueado',unavailable:'Indisponível'}
const brl=n=>Number(n).toLocaleString('pt-BR',{style:'currency',currency:'BRL'})
export default function CamaroteMap({event,getRemaining=()=>1,onSelect,onBuy,selectedId,readOnly=false,editor=false,onMove,onUpdate,onEditEvent,local=false,buyLabel,initialCategory,categoryOnly=null,saleMode='online'}){
 const [editingId,setEditingId]=useState(''),[statuses,setStatuses]=useState({}),[selected,setSelected]=useState(''),[category,setCategory]=useState(initialCategory||''),[zoomChoice,setZoomChoice]=useState(null),[mapRatio,setMapRatio]=useState(1.6)
 const [availability,setAvailability]=useState({eventId:null,state:'loading'}),[retry,setRetry]=useState(0)
 const zoomKey=mapZoomKey(event,editor)
 const initialZoom=mapZoom(event.venueMapZoom)
 const zoom=zoomChoice?.key===zoomKey?zoomChoice.value:initialZoom
 function setZoom(value){const next=mapZoom(value);setZoomChoice({key:zoomKey,value:next});if(editor)onEditEvent?.(current=>({...current,venueMapZoom:next}))}
 const recheckRelease=useCallback(()=>setRetry(n=>n+1),[])
 const releaseNow=useTicketReleaseClock(event,recheckRelease)
 const [removedMarker,setRemovedMarker]=useState(null)
 const shopping=!!buyLabel&&!editor&&!readOnly
 const verified=editor||local||availability.eventId===event.id&&availability.state==='ready'
 const viewport=useRef(null),chosenPin=useRef(null),mapCanvas=useRef(null),drag=useRef(null),suppressClick=useRef(null),focusPending=useRef(null)
 const currentId=editor?editingId:readOnly?selectedId:selected||selectedId
 const rooms=(event.ticketTypes||[]).filter(t=>t.type==='camarote'&&!t.numberedCategoryId&&(editor||!t.retiredForSales)&&(!categoryOnly||unitKind(t)===categoryOnly))
 const categories=getReservedCategories(event).filter(c=>rooms.some(t=>unitKind(t)===c.id))
 const selectedRoom=rooms.find(t=>t.id===selectedId)
 const activeCategory=readOnly&&selectedRoom?unitKind(selectedRoom):category|| (selectedRoom?unitKind(selectedRoom):categories[0]?.id)||''
 const visibleRooms=editor?rooms:rooms.filter(t=>unitKind(t)===activeCategory)
 const hasRooms=rooms.length>0
 useEffect(()=>{
  if(editor||local||!hasRooms)return
  let active=true
  const refresh=()=>rpc('camarote_availability',{target:event.id}).then(rows=>{if(active){setStatuses(Object.fromEntries(rows.map(r=>[r.id,r.status])));setAvailability({eventId:event.id,state:'ready'})}}).catch(()=>{if(active)setAvailability({eventId:event.id,state:'error'})})
  refresh();const timer=setInterval(refresh,15000)
  return()=>{active=false;clearInterval(timer)}
 },[event.id,editor,local,hasRooms,retry])
 useLayoutEffect(()=>{if(editor){if(focusPending.current===currentId&&chosenPin.current){chosenPin.current.focus({preventScroll:true});focusPending.current=null}return;}if(viewport.current&&chosenPin.current)viewport.current.scrollLeft=Math.max(0,chosenPin.current.offsetLeft-viewport.current.clientWidth/2)},[currentId,zoom,activeCategory,mapRatio,editor])
 function selectEditing(id){
  focusPending.current=id
  if(id===editingId&&chosenPin.current){chosenPin.current.focus({preventScroll:true});focusPending.current=null}
  setEditingId(id)
 }
 function startDrag(e,t,index){
  if(!editor||!onMove||e.button!==0)return
  e.preventDefault();e.stopPropagation();selectEditing(t.id);e.currentTarget.focus({preventScroll:true})
  drag.current={id:t.id,pointerId:e.pointerId,x:e.clientX,y:e.clientY,origin:markerPosition(t,index),rect:mapCanvas.current.getBoundingClientRect(),moved:false}
  e.currentTarget.setPointerCapture(e.pointerId)
 }
 function continueDrag(e){
  const state=drag.current;if(!state||state.pointerId!==e.pointerId)return
  e.preventDefault();e.stopPropagation();const dx=e.clientX-state.x,dy=e.clientY-state.y
  if(!state.moved&&Math.hypot(dx,dy)<2)return
  state.moved=true;const point=moveMarker(state.origin,dx,dy,state.rect);onMove(state.id,point.x,point.y)
 }
 function endDrag(e,cancel=false){
  const state=drag.current;if(!state||state.pointerId!==e.pointerId)return
  if(cancel&&state.moved)onMove(state.id,state.origin.x,state.origin.y)
  if(state.moved)suppressClick.current={id:state.id,until:e.timeStamp+400}
  drag.current=null;if(e.currentTarget.hasPointerCapture(e.pointerId))e.currentTarget.releasePointerCapture(e.pointerId)
 }
 function nudge(e,t,index){
  if(editor&&onUpdate&&['Delete','Backspace'].includes(e.key)){e.preventDefault();e.stopPropagation();removeMarker(t);return}
  if(!editor||!onMove||!mapCanvas.current)return
  const point=nudgeMarker(markerPosition(t,index),e.key,mapCanvas.current.getBoundingClientRect(),e)
  if(!point)return
  e.preventDefault();e.stopPropagation();setEditingId(t.id);onMove(t.id,point.x,point.y)
 }
 function removeMarker(ticket){
  setRemovedMarker({id:ticket.id,hidden:ticket.mapHidden})
  onUpdate?.(ticket.id,{mapHidden:true})
 }
 if(!hasRooms&&!editor)return null
 let url='';try{url=venueMapUrl(event.venueMapImage,{local})}catch{/* schematic remains usable */}
 const status=t=>t.soldInPerson?'sold':t.active===false?'blocked':!editor&&scheduledTicketRelease(t,releaseNow)?'unavailable':!verified?'unavailable':(!editor&&!local?statuses[t.id]||'unavailable':getRemaining(event,t)>0?'available':'unavailable')
 const current=visibleRooms.find(t=>t.id===currentId)
 return <section className={'camarote-section'+(editor?' editor-mode':shopping?' shopping-mode':'')} id="unidades-numeradas" aria-label={editor?'Posicionar unidades numeradas':readOnly?'Mapa da unidade escolhida':'Escolha sua unidade numerada'}>
  <div className="map-section-heading"><h2>{editor?'Posicione as unidades numeradas':readOnly?'Confira sua unidade no mapa':event.venueMapTitle||'Camarotes, mesas e unidades numeradas'}</h2>{editor&&onEditEvent&&<MapItemsMenu event={event} onChange={onEditEvent} onAdded={selectEditing}/>}</div>
  <p>{editor?'Arraste os números com o mouse ou toque. Clique em um marcador e use as setas: 1 px por vez; Shift: 10 px; Alt: 0,25 px. Você também pode tocar na planta para posicionar.':readOnly?'Confira o número e os ingressos da unidade selecionada antes do pagamento.':'Escolha a categoria e toque no número desejado. O preço é pela unidade inteira, com a quantidade de ingressos informada.'}</p>
  {!editor&&!readOnly&&<div className="reserved-categories">{categories.map(({id:kind,name:label})=><button type="button" className="ghost-btn" key={kind} aria-pressed={activeCategory===kind} onClick={()=>{setCategory(kind);setSelected('')}}>{label} • {rooms.filter(t=>unitKind(t)===kind&&status(t)==='available').length} disponíveis</button>)}</div>}
  {!verified&&<div className="unit-availability-alert" role="alert">{availability.state==='error'?<>Não foi possível confirmar a disponibilidade. Tente consultar novamente antes de continuar.<button type="button" className="ghost-btn" onClick={()=>{setAvailability({eventId:event.id,state:'loading'});setRetry(n=>n+1)}}>Consultar novamente</button></>:<>Conferindo os números disponíveis…</>}</div>}
  {(editor||activeCategory)&&<>
  {editor&&<label>Unidade a posicionar<select value={editingId} onChange={e=>selectEditing(e.target.value)}><option value="">Selecione</option>{rooms.map(t=><option key={t.id} value={t.id}>{t.name}</option>)}</select></label>}
  <div className={shopping?"unit-shopping-layout":""}><div className="unit-map-pane"><p className="muted">Deslize o mapa para os lados ou use a ampliação para conferir os números.</p><label className="reserved-zoom">Ampliar mapa<input type="range" min="1" max="3" step="0.1" value={zoom} onChange={e=>setZoom(Number(e.target.value))}/><output>{Math.round(zoom*100)}%</output></label><small>{editor?'Este zoom será o inicial para os clientes. Salve o evento para manter a configuração.':'Você pode ajustar o zoom durante a escolha. Ao abrir novamente, será usado o zoom definido pelo organizador.'}</small>{<button type="button" className="ghost-btn" onClick={()=>{setZoom(1);if(viewport.current){viewport.current.scrollLeft=0;viewport.current.scrollTop=0}}}>Ajustar à tela</button>}<div ref={viewport} className="reserved-map-scroll" tabIndex={0} role="region" aria-label="Mapa navegável: deslize para ver os números"><div ref={mapCanvas} style={{width:editor?`min(${zoom*100}%, ${mapRatio*440*zoom}px, ${mapRatio*48*zoom}vh)`:url?`min(${zoom*100}%, ${mapRatio*420*zoom}px, ${mapRatio*48*zoom}vh)`:(zoom*100)+'%'}} className={'camarote-map '+(!url?'schematic':'has-image')} onClick={editor?e=>{if(!editingId)return;const rect=e.currentTarget.getBoundingClientRect();onMove(editingId,mapCoordinate((e.clientX-rect.left)/rect.width*100),mapCoordinate((e.clientY-rect.top)/rect.height*100));chosenPin.current?.focus({preventScroll:true})}:undefined}>
   {url?<img draggable={false} onDragStart={e=>e.preventDefault()} onLoad={e=>{if(e.currentTarget.naturalWidth&&e.currentTarget.naturalHeight)setMapRatio(e.currentTarget.naturalWidth/e.currentTarget.naturalHeight);if(viewport.current&&chosenPin.current)viewport.current.scrollLeft=Math.max(0,chosenPin.current.offsetLeft-viewport.current.clientWidth/2)}} src={url} alt={event.venueMapDescription||'Planta do evento'}/>:<div className="camarote-stage">PALCO / ÁREA PRINCIPAL</div>}
   {visibleRooms.map((t,i)=>t.mapHidden||!editor&&(t.mapPositioned===false||url&&!event.publicMapMarkers)?null:<button type="button" key={t.id} data-unit-id={t.id} ref={current?.id===t.id?chosenPin:null} style={{left:markerPosition(t,i).x+'%',top:markerPosition(t,i).y+'%',...(t.mapSize!=null?{width:markerSize(t.mapSize)+'%',height:'auto',aspectRatio:'1',minWidth:0,minHeight:0,maxWidth:'none',padding:0,borderRadius:'20%',fontSize:`clamp(5px, ${markerSize(t.mapSize)*.42}cqw, 32px)`}: {})}} className={'camarote-pin '+status(t)+(current?.id===t.id?' chosen':'')} disabled={!editor&&(readOnly||status(t)!=='available')} aria-label={t.name+' • '+labels[status(t)]+' • '+brl(t.price)+' • '+(t.wristbands||8)+' pulseiras'} aria-pressed={current?.id===t.id} onPointerDown={e=>startDrag(e,t,i)} onPointerMove={continueDrag} onPointerUp={e=>endDrag(e)} onPointerCancel={e=>endDrag(e,true)} onLostPointerCapture={()=>{drag.current=null}} onKeyDown={e=>nudge(e,t,i)} onClick={e=>{e.stopPropagation();if(suppressClick.current?.id===t.id&&e.timeStamp<suppressClick.current.until)return;if(editor)selectEditing(t.id);else{setSelected(t.id);onSelect?.(t)}}}>{unitMarkerLabel(t)}</button>)}
  </div>
  </div>
  {url&&<p><a className="ghost-btn" href={url} target="_blank" rel="noopener noreferrer">Ver planta original enviada ↗</a><small> A mesma imagem cadastrada pelo organizador, sem os marcadores do site.</small></p>}
  {event.venueMapDescription&&<p>{event.venueMapDescription}</p>}
  <p className="camarote-legend"><span className="available">● Disponível</span> · <span className="reserved">● Reservado</span> · <span className="sold">● Vendido</span> · <span className="blocked">● Bloqueado</span></p></div>{shopping&&<UnitShoppingList now={releaseNow} event={event} numberOnly={!!categoryOnly&&visibleRooms.every(t=>t.reservationKind==='table')} key={activeCategory} units={visibleRooms} status={status} disabled={!verified} selectedId={current?.id} onSelect={t=>{setSelected(t.id);onSelect?.(t)}}/>}</div>
  {shopping&&!current&&<p className="unit-selection-prompt">Escolha um número disponível no mapa ou na lista para ver o valor e continuar.</p>}
  {current&&<div className="camarote-detail" role="status"><strong>{current.name} • {brl(current.price)}</strong><p>{current.wristbands||8} ingressos individuais • {readOnly?'Unidade selecionada':labels[status(current)]}</p>{shopping&&<><p className="unit-payment-note">{saleMode==='cash'?'Venda da unidade inteira. Os QR Codes serão emitidos após você confirmar o dinheiro recebido.':'Compra da unidade inteira. Cada pessoa recebe seu próprio QR Code após a confirmação do pagamento.'}</p><p className="unit-total">{saleMode==='cash'?'Preço cadastrado, sem taxa: ':'Total com taxa: '}<strong>{brl(calculateFees(Number(current.price),0,event.feeRate??0.1,event.feePayer||'buyer').total)}</strong><small>{saleMode==='cash'?'Você pode ajustar o nome e o valor abaixo. A disponibilidade será conferida novamente ao gerar.':'Valor antes de cupons. A seleção só é reservada no checkout.'}</small></p>{status(current)!=='available'&&<p role="alert">Esta unidade não está disponível. Escolha outro número ou atualize a consulta.</p>}</>}{!editor&&!readOnly&&onBuy&&<button type="button" className="primary-small" disabled={status(current)!=='available'} onClick={()=>onBuy(current)}>{buyLabel||('Comprar '+current.name)}</button>}{editor&&<div className="map-marker-tools">{onUpdate&&<div className="map-remove-tools">{current.mapHidden?<button type="button" className="ghost-btn" onClick={()=>onUpdate(current.id,{mapHidden:false,mapPositioned:true})}>Recolocar no mapa</button>:<button type="button" className="danger" onClick={()=>removeMarker(current)}>Remover do mapa</button>}{removedMarker&&<button type="button" className="ghost-btn" onClick={()=>{onUpdate(removedMarker.id,{mapHidden:removedMarker.hidden??false});setRemovedMarker(null)}}>Desfazer remoção</button>}<small>Remove somente a marcação. O ingresso, o estoque e os pedidos são preservados. Também pode usar Delete com o marcador selecionado.</small></div>}<p className="map-direct-hint">Selecionado: pode arrastar ou usar as setas do teclado agora.</p>{onUpdate&&<label className="reserved-zoom">Tamanho do quadrado<input type="range" min="1" max="14" step=".25" value={markerSize(current.mapSize)} onChange={e=>onUpdate(current.id,{mapSize:Number(e.target.value)})}/><output>{markerSize(current.mapSize)}%</output></label>}<details className="map-advanced"><summary>Ajuste avançado por coordenadas</summary><div className="form-grid">{['mapX','mapY'].map(key=><label key={key}>{key==='mapX'?'Posição horizontal (%)':'Posição vertical (%)'}<input type="number" min="0" max="100" step="0.01" value={current[key]??50} onChange={e=>onMove(current.id,key==='mapX'?Number(e.target.value):Number(current.mapX??50),key==='mapY'?Number(e.target.value):Number(current.mapY??50))}/></label>)}</div></details></div>}</div>}
  {!readOnly&&!shopping&&<details className="camarote-list-toggle"><summary>Escolher pela lista de nomes e números</summary><div className="camarote-list">{visibleRooms.map(t=><button type="button" key={t.id} disabled={!editor&&(readOnly||status(t)!=='available')} onClick={()=>editor?selectEditing(t.id):(setSelected(t.id),onSelect?.(t))}>{t.name} • {brl(t.price)} • {t.wristbands||8} pulseiras • {labels[status(t)]}</button>)}</div></details>}
 </>}
 </section>
}
