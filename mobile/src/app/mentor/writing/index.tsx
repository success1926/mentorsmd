import { Redirect } from "expo-router";

// The Notebook opens as the website's own page, already signed in.
export default function Writing() {
  return <Redirect href={{ pathname: "/site", params: { path: "/dashboard/notebook" } }} />;
}
