"""Dual-screen Demo Control Panel router (`/demo-control` & `/api/v1/demo/*`)."""

from __future__ import annotations

from fastapi import APIRouter
from fastapi.responses import HTMLResponse

from app.services.demo_sim_service import (
    DemoSimState,
    DemoSimUpdateRequest,
    get_demo_state,
    reset_demo_state,
    update_demo_state,
)

api_router = APIRouter(prefix="/demo", tags=["Demo Control"])
page_router = APIRouter(include_in_schema=False)


@api_router.get("/state", response_model=DemoSimState)
async def read_demo_state() -> DemoSimState:
    return get_demo_state()


@api_router.post("/state", response_model=DemoSimState)
async def set_demo_state(payload: DemoSimUpdateRequest) -> DemoSimState:
    return update_demo_state(payload)


@api_router.post("/reset", response_model=DemoSimState)
async def clear_demo_state() -> DemoSimState:
    return reset_demo_state()


DEMO_CONTROL_HTML = """<!DOCTYPE html>
<html lang="vi">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>DiGo — Bảng điều khiển Mô phỏng Thuật toán</title>
  <style>
    :root {
      --bg: #f6f8f7; --card: #ffffff; --ink: #122620; --muted: #5a6d66;
      --accent: #166e53; --accent-soft: #e6f4ee; --border: #dce5e1;
      --warn: #b45309; --warn-bg: #fef3c7; --danger: #b91c1c; --danger-bg: #fee2e2;
    }
    * { box-sizing: border-box; }
    body {
      margin: 0; padding: 24px; background: var(--bg); color: var(--ink);
      font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif;
      line-height: 1.45;
    }
    .wrap { max-width: 1020px; margin: 0 auto; }
    header {
      display: flex; flex-wrap: wrap; justify-content: space-between; align-items: center;
      gap: 12px; margin-bottom: 18px;
    }
    h1 { margin: 0; font-size: 22px; letter-spacing: -0.02em; }
    .sub { color: var(--muted); font-size: 13px; margin-top: 3px; }
    .status-pill {
      display: inline-flex; align-items: center; gap: 8px; padding: 8px 14px;
      border-radius: 999px; font-size: 13px; font-weight: 600;
      border: 1px solid var(--border); background: var(--card);
    }
    .dot { width: 9px; height: 9px; border-radius: 50%; background: #9ca3af; }
    .dot.live { background: #16a34a; box-shadow: 0 0 0 4px rgba(22,163,74,.18); }
    .grid { display: grid; grid-template-columns: repeat(auto-fit, minmax(225px, 1fr)); gap: 11px; }
    .card {
      background: var(--card); border: 1px solid var(--border); border-radius: 14px;
      padding: 16px; margin-bottom: 16px; box-shadow: 0 2px 10px rgba(18,38,32,0.04);
    }
    .card h2 { margin: 0 0 10px; font-size: 15px; color: var(--ink); }
    .preset {
      text-align: left; padding: 12px 13px; border-radius: 12px; cursor: pointer;
      border: 1.5px solid var(--border); background: #fff; transition: all .15s ease;
    }
    .preset:hover { border-color: var(--accent); background: var(--accent-soft); transform: translateY(-1px); }
    .preset.danger:hover { border-color: var(--danger); background: var(--danger-bg); }
    .preset.warn:hover { border-color: var(--warn); background: var(--warn-bg); }
    .preset strong { display: block; font-size: 13.5px; color: var(--ink); margin-bottom: 3px; }
    .preset span { display: block; font-size: 12px; color: var(--muted); }
    .controls { display: grid; grid-template-columns: repeat(auto-fit, minmax(260px, 1fr)); gap: 14px; }
    .field label { display: flex; justify-content: space-between; font-size: 13px; font-weight: 600; margin-bottom: 5px; }
    .field input[type="range"], .field select { width: 100%; }
    .field select {
      padding: 8px 10px; border-radius: 8px; border: 1px solid var(--border); font-size: 13px;
    }
    .checks { display: flex; flex-wrap: wrap; gap: 14px; margin-top: 12px; }
    .checks label { display: inline-flex; align-items: center; gap: 6px; font-size: 13px; font-weight: 600; cursor: pointer; }
    .actions { display: flex; flex-wrap: wrap; gap: 10px; margin-top: 14px; }
    button.btn {
      padding: 10px 18px; border-radius: 10px; border: none; font-size: 13.5px; font-weight: 700; cursor: pointer;
    }
    .btn-primary { background: var(--accent); color: #fff; }
    .btn-primary:hover { filter: brightness(1.06); }
    .btn-reset { background: #e5e7eb; color: #111827; }
    .btn-reset:hover { background: #d1d5db; }
    .log {
      font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace;
      font-size: 12px; background: #0f1c18; color: #d8f3e8;
      padding: 12px; border-radius: 10px; max-height: 170px; overflow-y: auto; white-space: pre-wrap;
    }
  </style>
</head>
<body>
  <div class="wrap">
    <header>
      <div>
        <h1>Bảng điều khiển Mô phỏng Demo — DiGo</h1>
        <div class="sub">Bấm kịch bản ở màn hình này → điện thoại (giao diện gốc) tự nhận thay đổi trong ~2 giây và chạy lại thuật toán.</div>
      </div>
      <div class="status-pill"><span id="statusDot" class="dot"></span><span id="statusText">Đang kiểm tra...</span></div>
    </header>

    <div class="card">
      <h2>1. Kịch bản 1 chạm cho 3 thuật toán cốt lõi</h2>
      <div class="grid">
        <button class="preset" onclick="applyPreset('reset')">
          <strong>Trở về thực tế (Reset)</strong>
          <span>Tắt toàn bộ ghi đè, điện thoại dùng thời tiết &amp; giờ thật.</span>
        </button>
        <button class="preset warn" onclick="applyPreset('rain85')">
          <strong>Mưa lớn 85%</strong>
          <span>TT1: điểm trong nhà lên Top · TT3: đề xuất đổi điểm ngoài trời.</span>
        </button>
        <button class="preset danger" onclick="applyPreset('storm_flood')">
          <strong>Bão 52 km/h + Ngập Q.1</strong>
          <span>TT1: h_safe = 0,25 · Bản đồ hiện vùng ngập đỏ · TT2/3: né ngập &amp; điểm hở.</span>
        </button>
        <button class="preset" onclick="applyPreset('early20')">
          <strong>Đi sớm 20 phút (Δt = −20p)</strong>
          <span>TT3: tự kích hoạt phương án Thêm điểm tham quan vào khoảng trống.</span>
        </button>
        <button class="preset warn" onclick="applyPreset('late25')">
          <strong>Trễ 25 phút + Kẹt xe 1,75×</strong>
          <span>TT3: kích hoạt phương án Nén thời lượng tham quan (0,78×, sàn 0,68).</span>
        </button>
        <button class="preset danger" onclick="applyPreset('late45_unstarted')">
          <strong>Trễ 45 phút (chưa đi điểm nào)</strong>
          <span>TT3: kích hoạt phương án Dời toàn bộ lịch sang ngày kế tiếp.</span>
        </button>
        <button class="preset warn" onclick="applyPreset('heat39')">
          <strong>Nắng nóng cực đoan 39 °C</strong>
          <span>TT1 &amp; TT3: chuyển ưu tiên sang bảo tàng/không gian có mái che.</span>
        </button>
        <button class="preset" onclick="applyPreset('hyst_normal')">
          <strong>Hysteresis: Mưa 65% (từ Bình thường)</strong>
          <span>Dưới ngưỡng khởi phát 70% → chưa cần đổi lịch.</span>
        </button>
        <button class="preset warn" onclick="applyPreset('hyst_warn')">
          <strong>Hysteresis: Mưa 65% (đang Cảnh báo)</strong>
          <span>Vượt ngưỡng duy trì 60% → tiếp tục duy trì cảnh báo đổi lịch.</span>
        </button>
      </div>
    </div>

    <div class="card">
      <h2>2. Tùy chỉnh thông số chi tiết</h2>
      <div class="controls">
        <div class="field">
          <label><span>Thời tiết</span><span id="vWeather">clear</span></label>
          <select id="inWeather">
            <option value="clear">Quang đãng (clear)</option>
            <option value="cloudy">Nhiều mây (cloudy)</option>
            <option value="rain">Mưa (rain)</option>
            <option value="storm">Bão mạnh (storm)</option>
            <option value="extreme_heat">Nắng nóng cực đoan (extreme_heat)</option>
          </select>
        </div>
        <div class="field">
          <label><span>Độ lệch tiến độ Δt</span><span id="vOffset">0 phút</span></label>
          <input id="inOffset" type="range" min="-60" max="90" step="5" value="0" />
        </div>
        <div class="field">
          <label><span>Xác suất mưa</span><span id="vProb">15%</span></label>
          <input id="inProb" type="range" min="0" max="100" step="5" value="15" />
        </div>
        <div class="field">
          <label><span>Hệ số kẹt xe (γ_global)</span><span id="vTraffic">1.00×</span></label>
          <input id="inTraffic" type="range" min="1.0" max="2.4" step="0.05" value="1.0" />
        </div>
        <div class="field">
          <label><span>Tốc độ gió</span><span id="vWind">12 km/h</span></label>
          <input id="inWind" type="range" min="0" max="70" step="2" value="12" />
        </div>
        <div class="field">
          <label><span>Nhiệt độ cảm nhận</span><span id="vTemp">32 °C</span></label>
          <input id="inTemp" type="range" min="24" max="42" step="1" value="32" />
        </div>
      </div>
      <div class="checks">
        <label><input id="inFlood" type="checkbox" /> Bật vùng ngập nặng Quận 1 (Dinh Độc Lập / Bưu điện)</label>
        <label><input id="inJam" type="checkbox" /> Bật vùng kẹt xe nặng trục Bến Thành</label>
        <label>
          Trạng thái trước đó (Hysteresis):
          <select id="inPrevSev" style="margin-left:6px;padding:4px 8px;border-radius:6px;border:1px solid #ccc;">
            <option value="">Mặc định (normal)</option>
            <option value="warning">warning</option>
            <option value="critical">critical</option>
          </select>
        </label>
      </div>
      <div class="actions">
        <button class="btn btn-primary" onclick="applyCustom()">Gửi sang điện thoại ngay</button>
        <button class="btn btn-reset" onclick="applyPreset('reset')">Reset về thực tế</button>
      </div>
    </div>

    <div class="card">
      <h2>3. Nhật ký trạng thái hiện tại</h2>
      <div id="logBox" class="log">Đang kết nối máy chủ FastAPI...</div>
    </div>
  </div>

  <script>
    const PRESETS = {
      rain85: {
        active: true, label: 'Mưa lớn 85%',
        weather_condition: 'rain', precipitation_prob: 85, wind_kmh: 24, feels_like_c: 28,
        time_offset_minutes: 0, traffic_delay_factor: 1.25, previous_severity: 'normal',
        inject_q1_flood: false, inject_q1_jam: false
      },
      storm_flood: {
        active: true, label: 'Bão 52 km/h + Ngập Q.1',
        weather_condition: 'storm', precipitation_prob: 95, wind_kmh: 52, feels_like_c: 27,
        time_offset_minutes: 10, traffic_delay_factor: 1.75, previous_severity: 'normal',
        inject_q1_flood: true, inject_q1_jam: false
      },
      early20: {
        active: true, label: 'Đi sớm 20 phút (Δt = −20p)',
        weather_condition: 'clear', precipitation_prob: 10, wind_kmh: 10, feels_like_c: 31,
        time_offset_minutes: -20, traffic_delay_factor: 1.0, previous_severity: 'normal',
        inject_q1_flood: false, inject_q1_jam: false
      },
      late25: {
        active: true, label: 'Trễ 25 phút + Kẹt xe 1,75×',
        weather_condition: 'cloudy', precipitation_prob: 20, wind_kmh: 14, feels_like_c: 33,
        time_offset_minutes: 25, traffic_delay_factor: 1.75, previous_severity: 'normal',
        inject_q1_flood: false, inject_q1_jam: true
      },
      late45_unstarted: {
        active: true, label: 'Trễ 45 phút (chưa khởi hành)',
        weather_condition: 'cloudy', precipitation_prob: 30, wind_kmh: 15, feels_like_c: 33,
        time_offset_minutes: 45, traffic_delay_factor: 1.3, previous_severity: 'normal',
        inject_q1_flood: false, inject_q1_jam: false
      },
      heat39: {
        active: true, label: 'Nắng nóng cực đoan 39 °C',
        weather_condition: 'extreme_heat', precipitation_prob: 5, wind_kmh: 10, feels_like_c: 39,
        time_offset_minutes: 0, traffic_delay_factor: 1.0, previous_severity: 'normal',
        inject_q1_flood: false, inject_q1_jam: false
      },
      hyst_normal: {
        active: true, label: 'Hysteresis: Mưa 65% (từ Bình thường)',
        weather_condition: 'rain', precipitation_prob: 65, wind_kmh: 18, feels_like_c: 29,
        time_offset_minutes: 0, traffic_delay_factor: 1.0, previous_severity: 'normal',
        inject_q1_flood: false, inject_q1_jam: false
      },
      hyst_warn: {
        active: true, label: 'Hysteresis: Mưa 65% (đang Cảnh báo)',
        weather_condition: 'rain', precipitation_prob: 65, wind_kmh: 18, feels_like_c: 29,
        time_offset_minutes: 0, traffic_delay_factor: 1.0, previous_severity: 'warning',
        inject_q1_flood: false, inject_q1_jam: false
      }
    };

    const $ = (id) => document.getElementById(id);
    function syncLabels() {
      $('vWeather').textContent = $('inWeather').value;
      const off = Number($('inOffset').value);
      $('vOffset').textContent = (off > 0 ? '+' : '') + off + ' phút';
      $('vProb').textContent = $('inProb').value + '%';
      $('vTraffic').textContent = Number($('inTraffic').value).toFixed(2) + '×';
      $('vWind').textContent = $('inWind').value + ' km/h';
      $('vTemp').textContent = $('inTemp').value + ' °C';
    }
    ['inWeather','inOffset','inProb','inTraffic','inWind','inTemp'].forEach((id) => {
      $(id).addEventListener('input', syncLabels);
    });

    function renderState(st) {
      $('statusDot').className = 'dot' + (st.active ? ' live' : '');
      $('statusText').textContent = st.active
        ? 'ĐANG MÔ PHỎNG (v' + st.version + '): ' + st.label
        : 'Chế độ thực tế (v' + st.version + ')';
      if (st.weather_condition) $('inWeather').value = st.weather_condition;
      $('inOffset').value = st.time_offset_minutes || 0;
      $('inProb').value = st.precipitation_prob ?? 15;
      $('inTraffic').value = st.traffic_delay_factor ?? 1.0;
      $('inWind').value = st.wind_kmh ?? 12;
      $('inTemp').value = st.feels_like_c ?? 32;
      $('inFlood').checked = !!st.inject_q1_flood;
      $('inJam').checked = !!st.inject_q1_jam;
      $('inPrevSev').value = st.previous_severity || '';
      syncLabels();
      $('logBox').textContent = JSON.stringify(st, null, 2);
    }

    async function applyPreset(key) {
      if (key === 'reset') {
        const res = await fetch('/api/v1/demo/reset', { method: 'POST' });
        renderState(await res.json());
        return;
      }
      const res = await fetch('/api/v1/demo/state', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(PRESETS[key]),
      });
      renderState(await res.json());
    }

    async function applyCustom() {
      const prev = $('inPrevSev').value || null;
      const body = {
        active: true,
        label: 'Tùy chỉnh (' + $('inWeather').value + ', Δt=' + $('inOffset').value + 'p)',
        weather_condition: $('inWeather').value,
        precipitation_prob: Number($('inProb').value),
        wind_kmh: Number($('inWind').value),
        feels_like_c: Number($('inTemp').value),
        time_offset_minutes: Number($('inOffset').value),
        traffic_delay_factor: Number($('inTraffic').value),
        previous_severity: prev,
        inject_q1_flood: $('inFlood').checked,
        inject_q1_jam: $('inJam').checked,
      };
      const res = await fetch('/api/v1/demo/state', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
      });
      renderState(await res.json());
    }

    fetch('/api/v1/demo/state').then((r) => r.json()).then(renderState).catch((e) => {
      $('logBox').textContent = 'Lỗi kết nối: ' + e;
    });
  </script>
</body>
</html>
"""


@page_router.get("/demo-control", response_class=HTMLResponse)
async def demo_control_page() -> HTMLResponse:
    return HTMLResponse(content=DEMO_CONTROL_HTML)
