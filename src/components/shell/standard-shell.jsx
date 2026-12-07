import { useCallback, useState } from "react";
import { useLocation, useMatches } from "react-router-dom";
import Header from "./header";
import Footer from "./footer";
import Nav from "./nav";
import CrossworkNav from "./crosswork-nav";
import { useShellState } from "./shell-state-context";
import "./shell.css";

export default function StandardShell({ children, navConfig }) {
  const matches = useMatches();
  const location = useLocation();
  const currentPath = matches[matches.length - 1]?.pathname || "/";
  const isCrosswork = currentPath === "/network-monitoring" || currentPath.startsWith("/network-monitoring/");
  const crossworkHome = new URLSearchParams(location.search).get('exploration') === 'query-based' ? '/network-monitoring?exploration=query-based' : '/network-monitoring';
  const { navCollapsed, setNavCollapsed } = useShellState();
  const [selected, setSelected] = useState(
    currentPath || (navConfig.length > 0 ? navConfig[0].value : null),
  );
  const Page = children || null;

  const handleOneCdScroll = useCallback((event) => {
    const target = event.currentTarget;
    const header = target
      .closest(".n-root")
      ?.querySelector("hbr-shell-header");

    header?.classList.toggle("scrolled", target.scrollTop > 160);
  }, []);

  return (
    <div className={`n-root ${isCrosswork ? "crosswork-shell navCollapsed" : navCollapsed ? "navCollapsed" : ""}`}>
      <Header productName={isCrosswork ? "Crosswork AI" : "Magnetic"} homeHref={isCrosswork ? crossworkHome : "/"} />
      <div className="n-container hbr-css__base-bg-gradient-layer">
        {isCrosswork ? <CrossworkNav /> : <Nav
          collapsed={navCollapsed}
          setCollapsed={setNavCollapsed}
          selected={selected}
          setSelected={setSelected}
          config={navConfig}
        />}
        <main className="n-content" onScroll={handleOneCdScroll}>
          <div className="hbr-css__glow-layer" aria-hidden="true" />
          <div className="n-page">{Page}</div>
          <Footer />
        </main>
      </div>
    </div>
  );
}
