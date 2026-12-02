import { useCallback, useEffect, useState } from 'react';
import { api } from './api';
import Logo from './components/Logo.jsx';
import ActionBar from './components/ActionBar.jsx';
import ManagerSection from './components/ManagerSection.jsx';
import BookingForm from './components/BookingForm.jsx';
import BookingModal from './components/BookingModal.jsx';
import AuthModal from './components/AuthModal.jsx';
import AccountBar from './components/AccountBar.jsx';
import Chatbot from './components/Chatbot.jsx';
import Footer from './components/Footer.jsx';

export default function App() {
  const [catalog, setCatalog] = useState(null);
  const [error, setError] = useState('');
  const [selected, setSelected] = useState(null);
  const [chatOpen, setChatOpen] = useState(false);
  // Customer account state. enabled=false (no database) means everyone books as a guest, like before.
  const [auth, setAuth] = useState({ ready: false, enabled: false, user: null });
  const [authModal, setAuthModal] = useState(null); // { mode: 'signup' | 'login', pending: service the person was trying to add }

  const loadAuth = () =>
    api.me()
      .then((r) => { const a = { ready: true, enabled: Boolean(r.enabled), user: r.user || null }; setAuth(a); return a; })
      .catch(() => { const a = { ready: true, enabled: false, user: null }; setAuth(a); return a; });
  useEffect(() => { loadAuth(); }, []);

  const load = () => {
    setError('');
    api
      .getServices()
      .then(setCatalog)
      .catch((e) => setError(e.message || 'Could not load services. Please try again.'));
  };
  useEffect(load, []);

  const closeChat = useCallback(() => setChatOpen(false), []);
  // Every way of adding a service (cards and chatbot) comes through here:
  // signed in -> open it with their details pre-filled; new or signed out -> sign-up form first.
  const requestService = async (service) => {
    if (!service) return;
    const a = auth.ready ? auth : await loadAuth();
    if (a.enabled && !a.user) setAuthModal({ mode: 'signup', pending: service });
    else setSelected(service);
  };
  const openService = (id) => requestService(catalog?.services.find((x) => x.id === id));
  const onAuthed = (user) => {
    setAuth({ ready: true, enabled: true, user });
    const pending = authModal?.pending;
    setAuthModal(null);
    if (pending) setSelected(pending); // carry on to the service they picked
  };
  const logout = async () => {
    await api.logout().catch(() => {});
    setSelected(null);
    setAuth((a) => ({ ...a, user: null }));
  };
  // The session ended while a booking was open: ask them to log in again, then bring the service back.
  const sessionEnded = () => {
    const pending = selected;
    setSelected(null);
    setAuth({ ready: true, enabled: true, user: null });
    setAuthModal({ mode: 'login', pending });
  };
  const goBooking = () => document.getElementById('booking')?.scrollIntoView({ behavior: 'smooth' });

  return (
    <>
      <AccountBar
        user={auth.user}
        onLogin={() => setAuthModal({ mode: 'login', pending: null })}
        onSignup={() => setAuthModal({ mode: 'signup', pending: null })}
        onLogout={logout}
      />
      <header className="hero" id="top">
        <Logo />
        <h1>Everyday Assistance, Inside and Outside Your Home.</h1>
        <p className="hero-sub">
          Your trusted companion for everyday needs. Simple, convenient and reliable assistance whenever you need it.
        </p>
        <ActionBar onChatbot={() => setChatOpen(true)} />
        {auth.enabled && !auth.user && (
          <p className="hero-perk">
            Create a free account once. Every booking after that is pre-filled.{' '}
            <button type="button" className="link-btn" onClick={() => setAuthModal({ mode: 'signup', pending: null })}>Sign up</button>
          </p>
        )}
      </header>

      <main className="managers">
        {error && (
          <div className="notice" role="alert">
            <p>{error}</p>
            <button className="btn btn-ghost" onClick={load}>Try again</button>
          </div>
        )}
        {!catalog && !error && <p className="loading">Loading services…</p>}
        {catalog &&
          catalog.managers.map((m) => (
            <ManagerSection
              key={m.id}
              manager={m}
              services={catalog.services.filter((s) => s.manager === m.id)}
              onSelect={requestService}
            />
          ))}
        <BookingForm user={auth.user} />
      </main>

      <Footer />

      {selected && (
        <BookingModal
          service={selected}
          user={auth.user}
          onLoginRequired={sessionEnded}
          convenienceFee={catalog.convenienceFee}
          paymentMode={catalog.paymentMode}
          onClose={() => setSelected(null)}
        />
      )}

      {authModal && (
        <AuthModal
          initialMode={authModal.mode}
          service={authModal.pending}
          onSuccess={onAuthed}
          onClose={() => setAuthModal(null)}
        />
      )}

      <Chatbot
        open={chatOpen}
        onOpen={() => setChatOpen(true)}
        onClose={closeChat}
        catalog={catalog}
        onOpenService={openService}
        onBook={goBooking}
      />
    </>
  );
}
