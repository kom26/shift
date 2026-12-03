import { Check } from "lucide-react";
import type { PayBasis } from "../../core/storeExtensions";
import { usePref } from "../../state/app";
import { Form, Row, Section } from "../common/Form";
import { BarButton, NavBar, Sheet, useSheet } from "../common/Sheet";

/** 見込み給料の集計の基準(勤務ベース / 給料日ベース)だけを切り替える小さな設定画面(PayBasisSheet) */
export function PayBasisSheet({ open, onClose }: { open: boolean; onClose: () => void }) {
  return (
    <Sheet open={open} onClose={onClose} detents={["medium"]}>
      <PayBasisView />
    </Sheet>
  );
}

function PayBasisView() {
  const { close } = useSheet();
  const [payBasis, setPayBasis] = usePref<PayBasis>("payBasis", "work");
  const row = (label: string, value: PayBasis, last?: boolean) => (
    <Row onClick={() => setPayBasis(value)} last={last}>
      <span style={{ flex: 1 }}>{label}</span>
      {payBasis === value && <Check size={18} color="var(--accent)" strokeWidth={2.5} />}
    </Row>
  );
  return (
    <>
      <NavBar title="見込み給料の基準" trailing={<BarButton bold onClick={close}>完了</BarButton>} />
      <Form>
        <Section footer="勤務ベース: 表示中の月に働いた分 / 給料日ベース: 表示中の月に受け取る給料">
          {row("勤務ベース", "work")}
          {row("給料日ベース", "payday", true)}
        </Section>
      </Form>
    </>
  );
}
