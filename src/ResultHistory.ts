import { createContext } from "react";

// The result view only needs the game names, never the player's scores or ID.
export const ResultHistory = createContext<{ completed: string[]; signed: boolean }>({
  completed: [],
  signed: false,
});
