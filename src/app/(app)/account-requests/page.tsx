import { redirect } from "next/navigation";

export default function AccountRequestsRedirectPage() {
  redirect("/players?tab=requests");
}
