import { useEffect, useRef } from "react";
import JsBarcode from "jsbarcode";

export function AccessionBarcode({ value }: { value: string }) {
  const svgRef = useRef<SVGSVGElement>(null);

  useEffect(() => {
    if (!svgRef.current) return;
    JsBarcode(svgRef.current, value, {
      format: "CODE128",
      displayValue: false,
      height: 42,
      margin: 0,
      width: 1.6,
    });
  }, [value]);

  return <svg ref={svgRef} role="img" aria-label={`Barcode ${value}`} />;
}
