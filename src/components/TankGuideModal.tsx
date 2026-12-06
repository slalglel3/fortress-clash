import { X } from 'lucide-react';
import { ITEMS, TANK_LIST } from '../engine/tanks';
import type { ItemId } from '../engine/types';
import { getItemPropUrl } from '../assets/assetLoader';

export function TankGuideModal({ onClose }: { onClose: () => void }) {
  return (
    <div
      style={{
        position: 'fixed',
        inset: 0,
        background: 'rgba(2, 6, 23, 0.82)',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        padding: '14px',
        zIndex: 60,
      }}
    >
      <div
        style={{
          width: '100%',
          maxWidth: '720px',
          maxHeight: '88vh',
          background: '#0f172a',
          border: '1px solid #334155',
          borderRadius: '18px',
          padding: '16px',
          display: 'flex',
          flexDirection: 'column',
          gap: '12px',
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
          <h2 style={{ fontSize: '18px', fontWeight: 900 }}>탱크 도감 &amp; 조작 안내</h2>
          <button
            onClick={onClose}
            aria-label="닫기"
            style={{
              width: '36px',
              height: '36px',
              minWidth: '36px',
              minHeight: '36px',
              borderRadius: '10px',
              background: '#1e293b',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
            }}
          >
            <X size={20} />
          </button>
        </div>

        <div className="modal-body-scroll" style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
          {/* Quick Controls Summary */}
          <div
            style={{
              background: 'rgba(30, 41, 59, 0.8)',
              border: '1px solid rgba(56, 189, 248, 0.3)',
              borderRadius: '12px',
              padding: '12px',
              fontSize: '12px',
              lineHeight: 1.6,
              color: '#cbd5e1',
            }}
          >
            <div style={{ fontWeight: 800, color: '#38bdf8', marginBottom: '4px' }}>조작 &amp; 전술 팁</div>
            <div>• <b>조준</b>: 하단 톱니 조이스틱(▲▼ 포각 조절, ◀▶ 이동, 중앙 버튼 방향 반전)으로 포각(5°~85°)과 방향을 조절하며, 전장을 드래그해 카메라를 자유롭게 이동합니다.</div>
            <div>• <b>발사</b>: <b>[발사]</b> 버튼을 누르면 직선 파워 게이지가 차오르고, 떼는 순간 발사! 녹색 삼각 마커(직전 파워)를 참고하세요.</div>
            <div>• <b>지형 파괴 &amp; 번지</b>: 포탄이 맞은 자리는 실제로 패이며, 적 탱크 아래 땅을 파내면 낙사(번지 KO)시킬 수 있습니다.</div>
            <div>• <b>PC 서버 대전</b>: PC에서 <code>npm run server</code> 실행 후 폰 APK에서 Tailscale/LAN 주소로 최대 8인(사람+AI) 대결 가능!</div>
          </div>

          {/* 6 Tanks */}
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(290px, 1fr))', gap: '10px' }}>
            {TANK_LIST.map((tank) => (
              <div
                key={tank.id}
                style={{
                  background: 'rgba(30, 41, 59, 0.75)',
                  border: `1.5px solid ${tank.accentColor}`,
                  borderRadius: '12px',
                  padding: '10px',
                  display: 'flex',
                  flexDirection: 'column',
                  gap: '6px',
                }}
              >
                <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
                  <div
                    style={{
                      width: '68px',
                      height: '52px',
                      minWidth: '68px',
                      minHeight: '52px',
                      background: 'rgba(15, 23, 42, 0.75)',
                      borderRadius: '10px',
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'center',
                      padding: '4px',
                    }}
                  >
                    <img
                      src={`/assets/tanks/${tank.id}_quarter.png`}
                      alt={tank.name}
                      style={{ maxWidth: '100%', maxHeight: '100%', objectFit: 'contain' }}
                    />
                  </div>
                  <div>
                    <div style={{ fontSize: '15px', fontWeight: 900, color: '#f8fafc' }}>{tank.name}</div>
                    <div style={{ fontSize: '11px', color: '#94a3b8' }}>{tank.title}</div>
                    <div style={{ fontSize: '11px', color: '#cbd5e1', marginTop: '2px' }}>
                      HP {tank.maxHp} · 이동 {tank.moveSpeed} · 바람영향 {Math.round(tank.windFactor * 100)}%
                    </div>
                  </div>
                </div>
                {tank.weapons.map((w) => (
                  <div key={w.slot} style={{ fontSize: '11px', color: '#e2e8f0', background: 'rgba(15,23,42,0.6)', padding: '5px 8px', borderRadius: '8px' }}>
                    <b style={{ color: w.color }}>[{w.slot}번탄] {w.name}</b> (DMG {w.damage}
                    {w.projectileCount > 1 ? `×${w.projectileCount}` : ''}, 반경 {w.explosionRadius}, 딜레이 {w.delayCost})
                    <div style={{ color: '#94a3b8', marginTop: '1px' }}>{w.description}</div>
                  </div>
                ))}
              </div>
            ))}
          </div>

          {/* 4 Items */}
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))', gap: '8px' }}>
            {(['double', 'power', 'repair', 'teleport'] as ItemId[]).map((id) => (
              <div
                key={id}
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  gap: '8px',
                  background: 'rgba(30, 41, 59, 0.75)',
                  borderRadius: '10px',
                  padding: '8px',
                }}
              >
                <img
                  src={getItemPropUrl(id)}
                  alt={ITEMS[id].name}
                  style={{ width: '32px', height: '32px', minWidth: '32px', objectFit: 'contain' }}
                />
                <div style={{ fontSize: '11px' }}>
                  <div style={{ fontWeight: 800, color: ITEMS[id].color }}>{ITEMS[id].name}</div>
                  <div style={{ color: '#94a3b8' }}>{ITEMS[id].description}</div>
                </div>
              </div>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
}
