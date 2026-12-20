import { getAuth } from "@/lib/auth";
export const GET = (req: Request) => getAuth().GET(req);
export const POST = (req: Request) => getAuth().POST(req);
