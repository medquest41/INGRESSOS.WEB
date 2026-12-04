import AccountWelcome from './components/AccountWelcome'
import MetaPageView from './components/MetaPageView'
import './HeaderLayout.css'
import PublicMotionShell from './components/PublicMotionShell'
import EventSalesPortal from './pages/EventSalesPortal'
import EventSalesNetworkInvite from './pages/EventSalesNetworkInvite'
import './promoterNavigation.css'
import PromoterAdmin from './pages/PromoterAdmin'
import PromoterReferral from './pages/PromoterReferral'
import LegalPreferences from './pages/LegalPreferences'
import PromoterApplication from './pages/PromoterApplication'
import { Navigate, Route, Routes } from 'react-router-dom'
import SharedTicket from './pages/SharedTicket'
import Home from './pages/Home'
import Institutional from './pages/Institutional'
import OrganizerEvents from './pages/OrganizerEvents'
import { Footer, CookieBanner } from './components/PublicChrome'
import './experience16.css'
import Eventos from './pages/Eventos'
import Evento from './pages/Evento'
import Checkout from './pages/Checkout'
import MeusIngressos from './pages/MeusIngressos'
import Login from './pages/Login'
import ResetPassword from './pages/ResetPassword'
import Admin from './pages/Admin'
import CriarEvento from './pages/CriarEvento'
import ProtectedRoute from './components/ProtectedRoute'
import EventCinematic from './components/EventCinematic'
import EventVisualEditor from './pages/EventVisualEditor'
import './eventCinematic.css'

export default function App() {
  return (
    <PublicMotionShell><MetaPageView/><AccountWelcome/><Routes><Route path="/convite-divulgador/:secret" element={<EventSalesPortal/>}/><Route path="/minhas-divulgacoes" element={<EventSalesPortal/>}/><Route path="/indicacao/:token" element={<PromoterReferral/>}/><Route path="/admin/promotores" element={<ProtectedRoute roles={['admin']}><PromoterAdmin/></ProtectedRoute>}/><Route path="/preferencias-legais" element={<LegalPreferences/>}/><Route path="/promotores" element={<PromoterApplication/>}/>
      <Route path="/indicacao-promotor/:token" element={<EventSalesNetworkInvite/>}/>
      <Route path="/ingresso-compartilhado" element={<SharedTicket/>}/>
      <Route path="/institucional/:slug" element={<Institutional/>}/>
      <Route path="/organizador/:organizerId" element={<OrganizerEvents/>}/>
      <Route path="/" element={<Home />} />
      <Route path="/eventos" element={<Eventos />} />
      <Route path="/evento/:eventKey" element={<EventCinematic><Evento /></EventCinematic>} />
      <Route path="/checkout" element={<Checkout />} />
      <Route path="/ingressos" element={<ProtectedRoute><MeusIngressos /></ProtectedRoute>} />
      <Route path="/meus-ingressos" element={<ProtectedRoute><MeusIngressos /></ProtectedRoute>} />
      <Route path="/login" element={<Login />} />
      <Route path="/redefinir-senha" element={<ResetPassword />} />
      <Route path="/criar-evento" element={<CriarEvento />} />
      <Route path="/admin/experiencia/:eventKey?" element={<ProtectedRoute roles={['admin','organizador']}><EventVisualEditor /></ProtectedRoute>} />
      <Route path="/admin" element={<ProtectedRoute roles={['admin', 'organizador', 'financeiro', 'checkin']}><Admin /></ProtectedRoute>} />
      <Route path="/admin/evento/:eventKey/:section?" element={<ProtectedRoute roles={['admin','organizador','financeiro','checkin']}><Admin /></ProtectedRoute>} />
      <Route path="*" element={<Navigate to="/" replace />} />
    </Routes><Footer/><CookieBanner/></PublicMotionShell>
  )
}
