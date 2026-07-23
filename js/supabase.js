/* global supabase */

const SUPABASE_URL = 'https://ytuqyvqlnqacixrvusov.supabase.co';
const SUPABASE_PUBLISHABLE_KEY = 'sb_publishable_8k3Bb4IWDoXBWrXxTgmEyA_2ncK4CdW';

const supabaseClient = supabase.createClient(SUPABASE_URL, SUPABASE_PUBLISHABLE_KEY, {
  auth: {
    persistSession: true,
    autoRefreshToken: true,
    detectSessionInUrl: true,
  },
});

window.PayrollStore = {
  async getSession() {
    const { data, error } = await supabaseClient.auth.getSession();
    if (error) throw error;
    return data.session;
  },

  async signInWithGoogle() {
    const { error } = await supabaseClient.auth.signInWithOAuth({
      provider: 'google',
      options: { redirectTo: `${window.location.origin}${window.location.pathname}` },
    });
    if (error) throw error;
  },

  async signOut() {
    const { error } = await supabaseClient.auth.signOut();
    if (error) throw error;
  },

  onAuthStateChange(callback) {
    return supabaseClient.auth.onAuthStateChange(callback);
  },

  async listPeriods() {
    const { data, error } = await supabaseClient
      .from('payroll_periods')
      .select('id, name, updated_at')
      .order('updated_at', { ascending: false });
    if (error) throw error;
    return data;
  },

  async createPeriod(name, snapshot) {
    const { data, error } = await supabaseClient
      .from('payroll_periods')
      .insert({ name, snapshot })
      .select('id, name, snapshot, updated_at')
      .single();
    if (error) throw error;
    return data;
  },

  async loadPeriod(id) {
    const { data, error } = await supabaseClient
      .from('payroll_periods')
      .select('id, name, snapshot, updated_at')
      .eq('id', id)
      .single();
    if (error) throw error;
    return data;
  },

  async savePeriod(id, snapshot) {
    const { data, error } = await supabaseClient
      .from('payroll_periods')
      .update({ snapshot })
      .eq('id', id)
      .select('id, updated_at')
      .single();
    if (error) throw error;
    return data;
  },
};
