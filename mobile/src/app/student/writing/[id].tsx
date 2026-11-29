import { useLocalSearchParams } from "expo-router";
import { WritingDocScreen } from "../../../components/writing";

export default function WritingDoc() {
  const { id } = useLocalSearchParams<{ id: string }>();
  return <WritingDocScreen id={String(id)} role="student" />;
}
