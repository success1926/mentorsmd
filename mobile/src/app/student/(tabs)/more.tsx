import { useRouter } from "expo-router";
import * as WebBrowser from "expo-web-browser";
import { View } from "react-native";
import { SwitchSideRow, useRefresh } from "../../../components/shared";
import { Card, Note, Row, Screen, T, TT } from "../../../components/ui";
import { dollars, SITE, useApi } from "../../../lib/api";

export default function More() {
  const router = useRouter();
  const credit = useApi<{ balanceCents: number }>("/api/me/credit");
  useRefresh(credit.reload);
  return (
    <Screen>
      <T>More</T>
      <View>
        <SwitchSideRow />
        <Row tt="Writing Room" ss="Your essays and your mentors’ comments" onPress={() => router.push("/student/writing")} />
        <Row tt="Calendar" ss="Upcoming and past calls" onPress={() => router.push("/student/calendar")} />
        <Row tt="MentorsMD Credit" ss={credit.data ? `${dollars(credit.data.balanceCents)} to spend` : "Used first at checkout"} onPress={() => router.push("/student/credit")} />
        <Row tt="Receipts" ss="Everything you’ve paid for" onPress={() => router.push("/student/receipts")} />
        <Row tt="Cycle Results" ss="Share where you were accepted" onPress={() => router.push("/student/results")} />
        <Row tt="About You" ss="Helps mentors prepare" onPress={() => router.push("/student/about-you")} />
        <Row tt="Settings" ss="Sign-in, phones signed in, delete account" onPress={() => router.push("/student/settings")} />
        <Row tt="Safety and Help" ss="Community guidelines, contact us" onPress={() => WebBrowser.openBrowserAsync(`${SITE}/contact`)} last />
      </View>
      <Card tone="tint"><TT>Gifts Are Bought on the Website</TT><Note>Give MentorsMD hours at mentorsmd.com/gift. Gifts you receive show up here as credit.</Note></Card>
    </Screen>
  );
}
