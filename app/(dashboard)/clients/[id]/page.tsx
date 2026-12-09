import ClientProfile from '@/components/clients/ClientProfile'

// A client's profile as its own page: the browser's back button works and
// other screens can link straight to it.
export default async function ClientProfilePage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params
  return <ClientProfile id={id} />
}
