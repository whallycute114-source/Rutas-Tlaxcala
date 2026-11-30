import { createContext, useCallback, useContext, useEffect, useState } from 'react'
import type { User } from '@supabase/supabase-js'
import { supabase } from '../lib/supabase'

/** Sesión de Supabase Auth con enlace mágico por correo. */
export function useAuth() {
  const [user, setUser] = useState<User | null>(null)
  const [ready, setReady] = useState(!supabase)

  useEffect(() => {
    if (!supabase) return
    supabase.auth.getSession().then(({ data }) => {
      setUser(data.session?.user ?? null)
      setReady(true)
    })
    const { data } = supabase.auth.onAuthStateChange((_e, session) => setUser(session?.user ?? null))
    return () => data.subscription.unsubscribe()
  }, [])

  const signIn = useCallback(async (email: string) => {
    if (!supabase) throw new Error('La base de datos no está conectada.')
    const { error } = await supabase.auth.signInWithOtp({
      email: email.trim(),
      options: { emailRedirectTo: window.location.origin + import.meta.env.BASE_URL },
    })
    if (error) throw new Error(error.message)
  }, [])

  const signOut = useCallback(async () => {
    await supabase?.auth.signOut()
  }, [])

  return { user, ready, signIn, signOut }
}

export type Auth = ReturnType<typeof useAuth>

export const AuthContext = createContext<Auth>({
  user: null,
  ready: true,
  signIn: async () => {},
  signOut: async () => {},
})
export const useAuthContext = () => useContext(AuthContext)
