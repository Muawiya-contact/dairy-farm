import WorkerProfile from "@/components/WorkerProfile";
export default async function WorkerProfilePage({ params }: { params: Promise<{ id: string }> }) { const { id } = await params; return <WorkerProfile id={id} />; }
