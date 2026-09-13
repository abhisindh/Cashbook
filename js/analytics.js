/**
 * js/analytics.js - Dashboard Analytics & Pure Vanilla SVG/Canvas Charting
 * 
 * Provides interactive period filtering, KPI metrics, spending pace projections,
 * category donut chart, and daily/cumulative spending bar chart.
 * 100% self-contained without external charting libraries.
 */

(function(window) {
  'use strict';

  class AnalyticsManager {
    constructor() {
      this.selectedPeriod = 'this_month'; // 'today' | 'this_week' | 'this_month' | 'last_month' | 'this_year' | 'last_year' | 'custom'
      this.customStartDate = null;
      this.customEndDate = null;
      this.showCumulativeChart = false;
    }

    /**
     * Compute start and end ISO dates for a given period preset
     */
    getDateRange(period, customStart = null, customEnd = null) {
      const now = new Date();
      const y = now.getFullYear();
      const m = now.getMonth();
      const d = now.getDate();

      const toISO = (date) => {
        const yr = date.getFullYear();
        const mo = String(date.getMonth() + 1).padStart(2, '0');
        const dy = String(date.getDate()).padStart(2, '0');
        return `${yr}-${mo}-${dy}`;
      };

      switch (period) {
        case 'today': {
          const todayStr = toISO(now);
          return { start: todayStr, end: todayStr, label: 'Today' };
        }

        case 'this_week': {
          // Monday as start of week
          const day = now.getDay();
          const diff = now.getDate() - day + (day === 0 ? -6 : 1);
          const monday = new Date(now.setDate(diff));
          const sunday = new Date(monday);
          sunday.setDate(monday.getDate() + 6);
          return { start: toISO(monday), end: toISO(sunday), label: 'This Week' };
        }

        case 'this_month': {
          const firstDay = new Date(y, m, 1);
          const lastDay = new Date(y, m + 1, 0);
          return { start: toISO(firstDay), end: toISO(lastDay), label: 'This Month' };
        }

        case 'last_month': {
          const firstDay = new Date(y, m - 1, 1);
          const lastDay = new Date(y, m, 0);
          return { start: toISO(firstDay), end: toISO(lastDay), label: 'Last Month' };
        }

        case 'this_year': {
          const firstDay = new Date(y, 0, 1);
          const lastDay = new Date(y, 11, 31);
          return { start: toISO(firstDay), end: toISO(lastDay), label: 'This Year' };
        }

        case 'last_year': {
          const firstDay = new Date(y - 1, 0, 1);
          const lastDay = new Date(y - 1, 11, 31);
          return { start: toISO(firstDay), end: toISO(lastDay), label: 'Last Year' };
        }

        case 'custom': {
          return {
            start: customStart || toISO(new Date(y, m, 1)),
            end: customEnd || toISO(now),
            label: 'Custom Range'
          };
        }

        default:
          return this.getDateRange('this_month');
      }
    }

    /**
     * Render SVG Donut Chart for Category Spending
     */
    renderDonutChart(svgContainer, categoriesData) {
      if (!svgContainer) return;
      svgContainer.innerHTML = '';

      if (!categoriesData || categoriesData.length === 0) {
        svgContainer.innerHTML = `
          <div class="empty-chart-notice">
            <span class="material-icons-outlined">pie_chart</span>
            <p>No expense data in this period</p>
          </div>
        `;
        return;
      }

      const colors = [
        '#3b82f6', '#10b981', '#f59e0b', '#ef4444', '#8b5cf6',
        '#ec4899', '#06b6d4', '#14b8a6', '#f97316', '#6366f1'
      ];

      const size = 200;
      const center = size / 2;
      const radius = 75;
      const strokeWidth = 30;

      let startAngle = 0;
      const paths = [];

      categoriesData.forEach((item, index) => {
        const pct = item.percentage / 100;
        const angle = pct * 360;
        const endAngle = startAngle + angle;
        const color = colors[index % colors.length];

        const x1 = center + radius * Math.cos((Math.PI * (startAngle - 90)) / 180);
        const y1 = center + radius * Math.sin((Math.PI * (startAngle - 90)) / 180);
        const x2 = center + radius * Math.cos((Math.PI * (endAngle - 90)) / 180);
        const y2 = center + radius * Math.sin((Math.PI * (endAngle - 90)) / 180);

        const largeArcFlag = angle > 180 ? 1 : 0;

        let pathData = '';
        if (categoriesData.length === 1 || pct >= 0.999) {
          // Full circle
          pathData = `
            M ${center} ${center - radius}
            A ${radius} ${radius} 0 1 1 ${center - 0.001} ${center - radius}
          `;
        } else {
          pathData = `
            M ${x1} ${y1}
            A ${radius} ${radius} 0 ${largeArcFlag} 1 ${x2} ${y2}
          `;
        }

        paths.push(`
          <path d="${pathData}" fill="none" stroke="${color}" stroke-width="${strokeWidth}"
                data-name="${item.name}" data-amount="${item.amount}" data-pct="${item.percentage.toFixed(1)}%">
            <title>${item.name}: ${window.CashbookConfig.formatCurrency(item.amount)} (${item.percentage.toFixed(1)}%)</title>
          </path>
        `);

        startAngle = endAngle;
      });

      svgContainer.innerHTML = `
        <svg viewBox="0 0 ${size} ${size}" class="donut-svg">
          ${paths.join('')}
        </svg>
      `;
    }

    /**
     * Render SVG/Canvas Daily / Cumulative Spending Bar & Line Chart
     */
    renderDailySpendingChart(container, dailyData, showCumulative = false) {
      if (!container) return;
      container.innerHTML = '';

      if (!dailyData || dailyData.length === 0) {
        container.innerHTML = `
          <div class="empty-chart-notice">
            <span class="material-icons-outlined">bar_chart</span>
            <p>No daily spending recorded for this timeframe</p>
          </div>
        `;
        return;
      }

      const width = 600;
      const height = 220;
      const padding = { top: 20, right: 30, bottom: 40, left: 60 };
      const chartWidth = width - padding.left - padding.right;
      const chartHeight = height - padding.top - padding.bottom;

      const maxDaily = Math.max(...dailyData.map(d => d.amount), 10);
      const maxCumulative = Math.max(...dailyData.map(d => d.cumulative), 10);
      const yMax = showCumulative ? maxCumulative : maxDaily;

      const barWidth = Math.max(2, Math.min(24, Math.floor(chartWidth / dailyData.length) - 2));

      // Grid lines
      const gridLines = [];
      const numTicks = 4;
      for (let i = 0; i <= numTicks; i++) {
        const val = (yMax / numTicks) * i;
        const yPos = padding.top + chartHeight - (val / yMax) * chartHeight;
        gridLines.push(`
          <line x1="${padding.left}" y1="${yPos}" x2="${width - padding.right}" y2="${yPos}" stroke="var(--border-subtle)" stroke-dasharray="3,3" />
          <text x="${padding.left - 8}" y="${yPos + 4}" text-anchor="end" class="chart-axis-label">${Math.round(val)}</text>
        `);
      }

      // Bars & Lines
      const bars = [];
      const linePoints = [];

      dailyData.forEach((item, index) => {
        const x = padding.left + (index + 0.5) * (chartWidth / dailyData.length);
        const barHeight = (item.amount / yMax) * chartHeight;
        const y = padding.top + chartHeight - barHeight;

        // Daily bar
        bars.push(`
          <rect x="${x - barWidth / 2}" y="${y}" width="${barWidth}" height="${Math.max(0, barHeight)}"
                rx="2" class="chart-bar">
            <title>${window.CashbookConfig.formatDate(item.date)}: ${window.CashbookConfig.formatCurrency(item.amount)}</title>
          </rect>
        `);

        // Cumulative line point
        const cumY = padding.top + chartHeight - (item.cumulative / maxCumulative) * chartHeight;
        linePoints.push(`${x},${cumY}`);
      });

      // Date ticks (show subset to prevent crowding)
      const dateTicks = [];
      const step = Math.ceil(dailyData.length / 7);
      dailyData.forEach((item, index) => {
        if (index % step === 0 || index === dailyData.length - 1) {
          const x = padding.left + (index + 0.5) * (chartWidth / dailyData.length);
          const parts = item.date.split('-');
          const label = `${parts[1]}/${parts[2]}`;
          dateTicks.push(`
            <text x="${x}" y="${height - padding.bottom + 18}" text-anchor="middle" class="chart-axis-label">${label}</text>
          `);
        }
      });

      let lineSvg = '';
      if (showCumulative) {
        lineSvg = `
          <polyline points="${linePoints.join(' ')}" fill="none" stroke="var(--primary)" stroke-width="2.5" class="chart-cum-line" />
        `;
      }

      container.innerHTML = `
        <svg viewBox="0 0 ${width} ${height}" class="spending-svg-chart">
          ${gridLines.join('')}
          ${bars.join('')}
          ${lineSvg}
          ${dateTicks.join('')}
        </svg>
      `;
    }
  }

  window.CashbookAnalytics = new AnalyticsManager();
})(window);
