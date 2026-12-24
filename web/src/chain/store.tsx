import { createContext, use, useEffect, useState, type ReactNode } from 'react';
import { loadDeployment, type Deployment } from './config.ts';

interface Store { /** undefined while loading, null when there are no contracts here */ deployment: Deployment | null | undefined; error: string }
const Ctx = createContext<Store>({ deployment: undefined, error: '' });
export const useStore = () => use(Ctx);

export function StoreProvider({ children }: { children: ReactNode }) {
  const [s, set] = useState<Store>({ deployment: undefined, error: '' });
  useEffect(() => { loadDeployment().then((deployment) => set({ deployment, error: '' }), (e: Error) => set({ deployment: null, error: e.message })); }, []);
  return <Ctx value={s}>{children}</Ctx>;
}
