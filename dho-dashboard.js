// ===== District Health Officer Command Dashboard =====

const map = L.map("map").setView([0.3476, 32.5825], 11);

L.tileLayer("https://{s}.basemaps.cartocdn.com/rastertiles/voyager/{z}/{x}/{y}{r}.png", {
  attribution:
    '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors &copy; <a href="https://carto.com/attributions">CARTO</a>',
  subdomains: "abcd",
  maxZoom: 20,
}).addTo(map);

const clinicMarkers = L.layerGroup().addTo(map);

let impactChart = null;

const MARKER_COLORS = {
  critical: "#ff5757",
  warning: "#ffb84d",
  healthy: "#00e6a0",
};

function getClinicMarkerColor(inventory) {
  if (inventory.some((item) => item.status === "critical")) {
    return MARKER_COLORS.critical;
  }
  if (inventory.some((item) => item.status === "warning")) {
    return MARKER_COLORS.warning;
  }
  return MARKER_COLORS.healthy;
}

function buildStockPopupContent(clinic) {
  const stockLines = clinic.inventory
    .filter((item) => item.quantity > 0)
    .map(
      (item) =>
        `<li><strong>${item.medicine}</strong>: ${item.quantity} units <span class="dho-popup-status dho-status-${item.status}">${item.status}</span></li>`
    )
    .join("");

  const stockSummary = stockLines
    ? `<ul class="dho-popup-list">${stockLines}</ul>`
    : '<p class="dho-popup-empty">No stock on hand.</p>';

  return `
    <div class="dho-popup">
      <h3 class="dho-popup-title">${clinic.name}</h3>
      <p class="dho-popup-subtitle">Inventory summary</p>
      ${stockSummary}
    </div>
  `;
}

function renderClinicMarkers(clinics) {
  clinicMarkers.clearLayers();

  clinics.forEach((clinic) => {
    const color = getClinicMarkerColor(clinic.inventory);

    L.circleMarker([clinic.lat, clinic.lng], {
      radius: 15,
      fillColor: color,
      color: "#ffffff",
      weight: 2.5,
      opacity: 1,
      fillOpacity: 0.92,
    })
      .bindPopup(buildStockPopupContent(clinic))
      .addTo(clinicMarkers);
  });
}

function renderImpactChart() {
  const canvas = document.getElementById("impactChart");
  if (!canvas) return;

  if (impactChart) {
    impactChart.destroy();
  }

  const centerTextPlugin = {
    id: "centerText",
    beforeDraw(chart) {
      const { ctx } = chart;
      const centerX = (chart.chartArea.left + chart.chartArea.right) / 2;
      const centerY = (chart.chartArea.top + chart.chartArea.bottom) / 2;

      ctx.save();
      ctx.font = "700 1.05rem -apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif";
      ctx.fillStyle = "#e6edf7";
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.fillText("System ROI", centerX, centerY);
      ctx.restore();
    },
  };

  impactChart = new Chart(canvas, {
    type: "doughnut",
    data: {
      labels: ["Stockouts Prevented", "Misdiagnoses Caught", "Time Saved (Hours)"],
      datasets: [
        {
          data: [45, 28, 120],
          backgroundColor: ["#00e6a0", "#5d9cff", "#a855f7"],
          borderColor: "#151b2e",
          borderWidth: 3,
          hoverOffset: 10,
        },
      ],
    },
    options: {
      responsive: true,
      maintainAspectRatio: true,
      cutout: "74%",
      plugins: {
        legend: {
          display: false,
        },
        tooltip: {
          backgroundColor: "#1a2235",
          titleColor: "#e6edf7",
          bodyColor: "#a8b5cd",
          borderColor: "#2a3548",
          borderWidth: 1,
          padding: 12,
          callbacks: {
            label(context) {
              return ` ${context.label}: ${context.parsed}`;
            },
          },
        },
      },
    },
    plugins: [centerTextPlugin],
  });
}

function capitalizeStatus(status) {
  return status.charAt(0).toUpperCase() + status.slice(1);
}

async function loadDashboard() {
  try {
    const response = await fetch("/api/dho/metrics", { credentials: "include" });
    if (!response.ok) {
      throw new Error(`Failed to load metrics (${response.status})`);
    }

    const metrics = await response.json();

    renderClinicMarkers(metrics.clinics);

    const triageLabel = document.getElementById("triage-count-label");
    if (triageLabel) {
      triageLabel.textContent = `${metrics.recentTriageCount} patients triaged (24h)`;
    }

    renderImpactChart();

    const inventoryTable = document.getElementById("inventory-table");
    const tableBody = inventoryTable?.querySelector("tbody") || document.getElementById("inventory-table-body");
    if (tableBody) {
      tableBody.innerHTML = "";

      metrics.clinics.forEach((clinic) => {
        clinic.inventory.forEach((item) => {
          const row = document.createElement("tr");
          row.innerHTML = `
            <td>${clinic.name}</td>
            <td>${item.medicine}</td>
            <td>${item.quantity}</td>
            <td><span class="status-${item.status}">${capitalizeStatus(item.status)}</span></td>
          `;
          tableBody.appendChild(row);
        });
      });
    }

    const alertsContainer = document.getElementById("alerts-container");
    if (alertsContainer) {
      alertsContainer.innerHTML = "";

      if (metrics.outbreakAlerts?.length > 0) {
        metrics.outbreakAlerts.forEach((alert) => {
          const card = document.createElement("div");
          card.className = "dho-outbreak-alert";
          card.innerHTML = `
            <div class="dho-outbreak-alert-title">${alert.disease}</div>
            <div class="dho-outbreak-alert-message">${alert.message}</div>
            <div class="dho-outbreak-alert-count">${alert.count} cases detected (48h)</div>
          `;
          alertsContainer.appendChild(card);
        });
      } else {
        alertsContainer.innerHTML = `<p class="dho-alerts-empty">No active outbreak alerts.</p>`;
      }
    }
  } catch (error) {
    console.error("Failed to load DHO dashboard:", error);

    const container = document.getElementById("alerts-container");
    if (container) {
      container.innerHTML = `
        <div class="dho-outbreak-alert">
          <div class="dho-outbreak-alert-title">Dashboard Error</div>
          <div class="dho-outbreak-alert-message">Could not load DHO metrics. Ensure the server is running.</div>
        </div>
      `;
    }
  }
}

const refreshBtn = document.getElementById("refreshDhoBtn");
if (refreshBtn) {
  refreshBtn.addEventListener("click", loadDashboard);
}

MediQueueAuth.ready.then((user) => {
  if (!user) return;
  loadDashboard();
});
