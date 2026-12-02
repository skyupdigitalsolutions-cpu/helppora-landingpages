import { User } from 'lucide-react';

// Sticky top bar: small logo on the left; Log in / Sign up (or "Hi, name" + Log out) on the right.
export default function AccountBar({ user, onLogin, onSignup, onLogout }) {
  return (
    <div className="topbar">
      <div className="topbar-inner">
        <a className="topbar-brand" href="#top" aria-label="Helppora home">
          <img src="/logo.png" alt="Helppora" width="70" height="36" onError={(e) => { e.currentTarget.style.display = 'none'; e.currentTarget.nextElementSibling.style.display = 'inline'; }} />
          <span style={{ display: 'none' }}>Helppora</span>
        </a>
        <div className="topbar-actions">
          {user ? (
            <>
              <span className="account-name"><User size={16} aria-hidden="true" /> Hi, {user.name.split(' ')[0]}</span>
              <button type="button" className="link-btn" onClick={onLogout}>Log out</button>
            </>
          ) : (
            <>
              <button type="button" className="link-btn" onClick={onLogin}>Log in</button>
              <button type="button" className="btn btn-primary account-signup" onClick={onSignup}>Sign up</button>
            </>
          )}
        </div>
      </div>
    </div>
  );
}
