CREATE TABLE solve_room (
  id TEXT PRIMARY KEY,
  revision INTEGER NOT NULL DEFAULT 0,
  expires INTEGER NOT NULL,
  state TEXT NOT NULL CHECK(json_valid(state))
) STRICT;
CREATE INDEX solve_room_expiry ON solve_room(expires);
