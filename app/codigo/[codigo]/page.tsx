import { notFound } from "next/navigation";

import { codigoDeEnlace } from "@/lib/referidos/codigo";
import { createClient } from "@/lib/supabase/server";
import GuardarCodigo from "./GuardarCodigo";

export const dynamic = "force-dynamic";
export const metadata = { title: "Código de referido | TransTech EOS", robots: { index: false } };

/** El enlace que comparte un vendedor. Deja su código en la cuenta antes de pagar, en la web o en la app. */
export default async function CodigoPage({ params }: { params: Promise<{ codigo: string }> }) {
  const codigo = codigoDeEnlace((await params).codigo);
  if (!codigo) notFound();

  const supabase = await createClient();
  const { data } = await supabase.auth.getUser();
  return <GuardarCodigo codigo={codigo} conSesion={Boolean(data.user)} />;
}
