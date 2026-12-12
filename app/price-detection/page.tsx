import { PageNavigation } from "@/components/page-navigation";
import { PriceDetectionWorkbench } from "@/components/price-detection-workbench";
import styles from "./page.module.css";

export default function PriceDetectionPage() {
  return <><PageNavigation current="price-detection" /><main className={styles.page}><header className={styles.hero}><span className={styles.kicker}>PRICE MONITOR</span><h1>가격 감지</h1><p>로그인 없이 국내·미국 종목과 감지 기준을 함께 관리합니다.</p></header><PriceDetectionWorkbench /></main></>;
}
