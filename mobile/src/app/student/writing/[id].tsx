import { Redirect, useLocalSearchParams } from "expo-router";

export default function WritingDoc() {
  const { id } = useLocalSearchParams<{ id: string }>();
  return <Redirect href={{ pathname: "/site", params: { path: `/dashboard/notebook/${encodeURIComponent(String(id))}` } }} />;
}
