import { useEffect, useRef, useState } from "react";
import { Link, NavLink } from "react-router-dom";
import { useAuth } from "../context/AuthContext";
import { useFriends } from "../hooks/useFriends";

// The page you're on is marked, so the bar doubles as "where am I".
function navLinkClass({ isActive }) {
  return `text-sm font-medium ${
    isActive ? "text-emerald-700" : "text-gray-700 hover:text-gray-900"
  }`;
}

// Persistent top bar for every protected page (see App.jsx's ProtectedRoute) -
// the app's one main menu, rather than each page inventing its own
// account/logout controls.
export default function NavBar() {
  const { user, logout } = useAuth();
  // Requests waiting on you are the only friend thing that needs doing, so
  // the count rides on the link rather than hiding on the Friends page.
  const { incoming, enabled: friendsEnabled } = useFriends();
  const [menuOpen, setMenuOpen] = useState(false);
  const menuRef = useRef(null);

  useEffect(() => {
    function handleClickOutside(e) {
      if (menuRef.current && !menuRef.current.contains(e.target)) setMenuOpen(false);
    }
    document.addEventListener("mousedown", handleClickOutside);
    return () => document.removeEventListener("mousedown", handleClickOutside);
  }, []);

  return (
    <nav className="border-b bg-white">
      {/* Matches the widest page container (GroupPage) so the bar's contents
          line up with the content beneath it rather than floating in from
          the edges. */}
      <div className="max-w-6xl mx-auto px-6 py-3 flex items-center justify-between">
        <Link to="/" className="flex items-center gap-2 font-bold text-emerald-700">
          <img src="/splitfinance-logo-nav.png" alt="" className="w-8 h-8 rounded-lg" />
          {/* The logo alone on a phone, so the links still fit on one line. */}
          <span className="hidden sm:inline">SplitFinance</span>
        </Link>

        <div className="flex items-center gap-4 sm:gap-5">
        <NavLink to="/" end className={navLinkClass}>
          Groups
        </NavLink>
        <NavLink to="/balances" className={navLinkClass}>
          Balances
        </NavLink>
        {friendsEnabled && (
          <NavLink to="/friends" className={navLinkClass}>
            Friends
            {incoming.length > 0 && (
              <span
                className="ml-1 inline-block min-w-5 text-center text-xs bg-emerald-600 text-white rounded-full px-1.5"
                aria-label={`${incoming.length} friend request${incoming.length === 1 ? "" : "s"}`}
              >
                {incoming.length}
              </span>
            )}
          </NavLink>
        )}
        <div className="relative" ref={menuRef}>
          <button
            onClick={() => setMenuOpen((open) => !open)}
            className="flex items-center gap-1 text-sm font-medium text-gray-700 hover:text-gray-900"
          >
            {/* Truncated on a phone, or a long name pushes the links off. */}
            <span className="truncate max-w-24 sm:max-w-none">{user?.name}</span>
            <span aria-hidden="true">▾</span>
          </button>

          {menuOpen && (
            <div className="absolute right-0 mt-2 w-40 bg-white border rounded shadow-lg py-1 text-sm z-10">
              {user?.isAdmin && (
                <Link
                  to="/admin"
                  onClick={() => setMenuOpen(false)}
                  className="block px-3 py-2 hover:bg-gray-50"
                >
                  Admin
                </Link>
              )}
              <Link
                to="/account"
                onClick={() => setMenuOpen(false)}
                className="block px-3 py-2 hover:bg-gray-50"
              >
                Account
              </Link>
              <button onClick={logout} className="block w-full text-left px-3 py-2 hover:bg-gray-50 text-red-600">
                Log out
              </button>
            </div>
          )}
        </div>
        </div>
      </div>
    </nav>
  );
}
