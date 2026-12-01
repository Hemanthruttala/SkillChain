
import React, {
  createContext,
  useState,
  useEffect
} from 'react';

import { supabase } from '../lib/supabase';

export const AuthContext = createContext();

export const AuthProvider = ({ children }) => {
  const [user, setUser] = useState(null);
  const [loading, setLoading] = useState(true);
  const [token, setToken] = useState(null);
  const [wallet, setWallet] = useState(null);
  const [walletConnected, setWalletConnected] = useState(false);

  // Get the user's profile and role from Supabase.
  const loadUserProfile = async (authUser) => {
    if (!authUser) {
      return null;
    }

    const { data: profile, error } = await supabase
      .from('profiles')
      .select('id, full_name, email, role')
      .eq('id', authUser.id)
      .single();

    if (error || !profile) {
      console.error('Profile loading error:', error);
      throw new Error('Your user profile could not be loaded. Please contact support.');
    }

    return {
      id: profile.id,
      email: profile.email,
      fullName: profile.full_name,
      role: profile.role
    };
  };

  // Restore a valid MetaMask connection.
  const verifyMetaMaskConnection = async (storedWallet) => {
    try {
      if (!window.ethereum) {
        localStorage.removeItem('wallet');
        return false;
      }

      const accounts = await window.ethereum.request({
        method: 'eth_accounts'
      });

      if (!accounts || accounts.length === 0) {
        localStorage.removeItem('wallet');
        return false;
      }

      if (
        accounts[0].toLowerCase() !== storedWallet.toLowerCase()
      ) {
        localStorage.removeItem('wallet');
        return false;
      }

      await window.ethereum.request({
        method: 'eth_chainId'
      });

      return true;
    } catch (error) {
      console.warn('MetaMask verification failed:', error);
      localStorage.removeItem('wallet');
      return false;
    }
  };

  // Restore the Supabase session and MetaMask wallet.
  useEffect(() => {
    let active = true;

    const initializeAuth = async () => {
      try {
        const {
          data: { session },
          error
        } = await supabase.auth.getSession();

        if (error) {
          throw error;
        }

        if (session && active) {
          setToken(session.access_token);

          try {
            const profile = await loadUserProfile(session.user);

            if (active) {
              setUser(profile);
            }
          } catch (profileError) {
            console.error(profileError);
            await supabase.auth.signOut();
          }
        }

        const storedWallet = localStorage.getItem('wallet');

        if (storedWallet && active) {
          const isValid = await verifyMetaMaskConnection(storedWallet);

          if (active) {
            setWallet(isValid ? storedWallet : null);
            setWalletConnected(isValid);
          }
        }
      } catch (error) {
        console.error('Authentication initialization error:', error);
        if (active) {
          setUser(null);
          setToken(null);
        }
      } finally {
        if (active) {
          setLoading(false);
        }
      }
    };

    initializeAuth();

    // Keep the app synchronized with Supabase login/logout events.
    const {
      data: { subscription }
    } = supabase.auth.onAuthStateChange((_event, session) => {
      if (!active) return;

      setToken(session?.access_token || null);

      if (!session) {
        setUser(null);
        return;
      }

      // Run profile lookup after the auth callback completes.
      Promise.resolve().then(async () => {
        try {
          const profile = await loadUserProfile(session.user);

          if (active) {
            setUser(profile);
          }
        } catch (error) {
          console.error('Profile synchronization error:', error);
          if (active) {
            setUser(null);
          }
        }
      });
    });

    return () => {
      active = false;
      subscription.unsubscribe();
    };
  }, []);

  // Sign in using Supabase email and password.
  const login = async (email, password) => {
    const { data, error } = await supabase.auth.signInWithPassword({
      email: email.trim(),
      password
    });

    if (error) {
      throw error;
    }

    const profile = await loadUserProfile(data.user);

    setUser(profile);
    setToken(data.session.access_token);

    return profile;
  };

  // Sign out from Supabase.
  const logout = async () => {
    const { error } = await supabase.auth.signOut();

    if (error) {
      throw error;
    }

    setUser(null);
    setToken(null);
    setWallet(null);
    setWalletConnected(false);

    localStorage.removeItem('wallet');
  };

  // Connect an already-authorized MetaMask account.
  const connectWallet = async (address) => {
    try {
      if (!window.ethereum) {
        throw new Error('MetaMask not installed');
      }

      try {
        await window.ethereum.request({
          method: 'eth_chainId'
        });
      } catch (error) {
        throw new Error(
          'MetaMask is locked. Please unlock it to continue.'
        );
      }

      const accounts = await window.ethereum.request({
        method: 'eth_accounts'
      });

      if (!accounts || accounts.length === 0) {
        throw new Error('No MetaMask account connected');
      }

      if (
        accounts[0].toLowerCase() !== address.toLowerCase()
      ) {
        throw new Error(
          'Connected account does not match. Please select the correct account in MetaMask.'
        );
      }

      setWallet(address);
      setWalletConnected(true);
      localStorage.setItem('wallet', address);
    } catch (error) {
      console.error('Wallet connection error:', error);

      setWallet(null);
      setWalletConnected(false);
      localStorage.removeItem('wallet');

      throw error;
    }
  };

  // Disconnect the wallet without signing out of SkillChain.
  const disconnectWallet = () => {
    setWallet(null);
    setWalletConnected(false);
    localStorage.removeItem('wallet');
  };

  return (
    <AuthContext.Provider
      value={{
        user,
        token,
        wallet,
        walletConnected,
        loading,
        login,
        logout,
        connectWallet,
        disconnectWallet
      }}
    >
      {children}
    </AuthContext.Provider>
  );
};

export const useAuth = () => {
  const context = React.useContext(AuthContext);

  if (!context) {
    throw new Error(
      'useAuth must be used within AuthProvider'
    );
  }

  return context;
};
