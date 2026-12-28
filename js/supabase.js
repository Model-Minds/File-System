import { createClient } from "https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2/+esm";

// Configure with your Supabase project URL and publishable key.
const supabaseUrl = "https://fahbylvvcmmtzcczksbm.supabase.co";
const supabasePublishableKey = "sb_publishable_4flW4uOVebPKx8jjH2_hyQ_VXH_9zXT";

export const supabase = createClient(supabaseUrl, supabasePublishableKey);
