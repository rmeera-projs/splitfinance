import { useCallback, useEffect, useState } from "react";
import api from "../api/client";
import { useAuth } from "../context/AuthContext";

const EMPTY = { friends: [], incoming: [], outgoing: [] };

// The signed-in user's friends and pending requests (GET /api/friends), plus
// the actions on them. Each component that needs it fetches its own copy;
// it's one small query, and it keeps every page correct without a shared
// cache to keep in step.
//
// A demo account has no friends by design (the server refuses every friend
// action for one), so this doesn't ask.
export function useFriends() {
  const { user } = useAuth();
  const enabled = Boolean(user && !user.isDemo);
  const [data, setData] = useState(EMPTY);
  const [loaded, setLoaded] = useState(false);

  const refresh = useCallback(async () => {
    if (!enabled) return;
    try {
      const { data: fresh } = await api.get("/friends");
      // Each list defaulted on its own, so a partial or unexpected response
      // can never take down the page that's showing friends as an extra.
      setData({
        friends: Array.isArray(fresh?.friends) ? fresh.friends : [],
        incoming: Array.isArray(fresh?.incoming) ? fresh.incoming : [],
        outgoing: Array.isArray(fresh?.outgoing) ? fresh.outgoing : [],
      });
    } catch {
      // Friends are an extra on every page that shows them; a failed fetch
      // leaves the page working, just without them.
    } finally {
      setLoaded(true);
    }
  }, [enabled]);

  useEffect(() => {
    refresh();
  }, [refresh]);

  // Where I stand with one particular person, for the group member menu.
  const statusFor = useCallback(
    (userId) => {
      const find = (list) => list.find((entry) => entry.user.id === userId);
      const friend = find(data.friends);
      if (friend) return { state: "friends", friendshipId: friend.friendshipId };
      const incoming = find(data.incoming);
      if (incoming) return { state: "incoming", friendshipId: incoming.friendshipId };
      const outgoing = find(data.outgoing);
      if (outgoing) return { state: "outgoing", friendshipId: outgoing.friendshipId };
      return { state: "none" };
    },
    [data]
  );

  async function sendRequest(userId) {
    const { data: result } = await api.post("/friends/requests", { userId });
    await refresh();
    return result;
  }

  async function accept(friendshipId) {
    await api.post(`/friends/requests/${friendshipId}/accept`);
    await refresh();
  }

  // Decline, cancel and unfriend are one action on the server.
  async function remove(friendshipId) {
    await api.delete(`/friends/${friendshipId}`);
    await refresh();
  }

  return { ...data, enabled, loaded, statusFor, refresh, sendRequest, accept, remove };
}
