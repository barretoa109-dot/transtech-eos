import { regionalInicial } from "@/lib/regional/servidor";
import { createClient } from "@/lib/supabase/server";

import ProveedorRegional from "../components/regional/ProveedorRegional";

export default async function Layout({ children }: { children: React.ReactNode }) {
  const supabase = await createClient();
  const { data } = await supabase.auth.getUser();
  return (
    <ProveedorRegional inicial={await regionalInicial(supabase, data.user?.id ?? null)}>{children}</ProveedorRegional>
  );
}
