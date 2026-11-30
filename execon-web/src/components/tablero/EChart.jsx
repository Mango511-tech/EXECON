import { useEffect, useRef } from 'react';
import { useTheme } from '@mui/material/styles';
import * as echarts from 'echarts/core';
import { BarChart, LineChart } from 'echarts/charts';
import { GridComponent, LegendComponent, TooltipComponent } from 'echarts/components';
import { CanvasRenderer } from 'echarts/renderers';

// Solo se registran los módulos que usa el tablero (barras y líneas).
echarts.use([BarChart, LineChart, GridComponent, LegendComponent, TooltipComponent, CanvasRenderer]);

/**
 * Gráfica ligera: sin animaciones, una instancia por montaje,
 * redimensionado con ResizeObserver (agrupado por frame).
 */
export default function EChart({ option, height = 220 }) {
  const ref = useRef(null);
  const chartRef = useRef(null);
  const theme = useTheme();
  const dark = theme.palette.mode === 'dark';

  useEffect(() => {
    const chart = echarts.init(ref.current, null, { renderer: 'canvas' });
    chartRef.current = chart;

    let frame = 0;
    const observer = new ResizeObserver(() => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(() => chart.resize());
    });
    observer.observe(ref.current);

    return () => {
      cancelAnimationFrame(frame);
      observer.disconnect();
      chart.dispose();
      chartRef.current = null;
    };
  }, []);

  useEffect(() => {
    if (!chartRef.current || !option) return;
    const text = dark ? '#CBD5E1' : '#475569';
    const grid = dark ? 'rgba(148,163,184,.18)' : '#E8EEF5';

    chartRef.current.setOption(
      {
        animation: false,
        textStyle: { fontFamily: 'inherit', color: text },
        tooltip: {
          trigger: 'axis',
          confine: true,
          backgroundColor: dark ? '#1E293B' : '#FFFFFF',
          borderColor: dark ? '#334155' : '#D8E1EC',
          textStyle: { color: dark ? '#F1F5F9' : '#334155', fontSize: 12 },
        },
        legend: option.series?.length > 1
          ? { top: 0, right: 0, icon: 'roundRect', itemWidth: 10, itemHeight: 10, textStyle: { color: text, fontSize: 11 } }
          : undefined,
        grid: { left: 8, right: 12, top: option.series?.length > 1 ? 28 : 12, bottom: 4, containLabel: true },
        ...option,
        xAxis: decorateAxis(option.xAxis, text, grid),
        yAxis: decorateAxis(option.yAxis, text, grid),
      },
      { notMerge: true, lazyUpdate: true },
    );
  }, [option, dark]);

  return <div ref={ref} style={{ width: '100%', height }} />;
}

function decorateAxis(axis, text, grid) {
  if (!axis) return axis;
  const apply = (a) => ({
    axisTick: { show: false },
    axisLine: { show: a.type === 'category', lineStyle: { color: grid } },
    splitLine: { show: a.type === 'value', lineStyle: { color: grid, type: 'dashed' } },
    ...a,
    axisLabel: { color: text, fontSize: 11, hideOverlap: true, ...(a.axisLabel || {}) },
  });
  return Array.isArray(axis) ? axis.map(apply) : apply(axis);
}
