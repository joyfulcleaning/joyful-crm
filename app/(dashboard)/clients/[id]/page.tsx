import { redirect } from 'next/navigation'

// The client profile opens over the clients list (/clients?client=<id>), like
// the staff profile. Links to the old address still land on it.
export default async function ClientProfileRedirect({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params
  redirect(`/clients?client=${encodeURIComponent(id)}`)
}
