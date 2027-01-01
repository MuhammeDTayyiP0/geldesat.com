import { createContext, useContext } from "react";
import type { Scope } from "@/lib/admin-access";
export const WorkspaceContext = createContext<{ v2: boolean; scope: Scope }>({ v2: false, scope: "owner" });
export const useWorkspace = () => useContext(WorkspaceContext);
