import React, { useState } from 'react';
import { CartridgeSpec, CARTRIDGE_PRESETS } from '../types/cartridge';
import { analyzeSetbackFrontend } from '../utils/volumetrics';
import { getChamberRadiusAt, resolveChamberSpec } from '../engine';
import { CartridgePickerModal } from './modals/CartridgePickerModal';
import { Scale, CheckCircle2, AlertTriangle, Search } from 'lucide-react';

interface SetbackModalProps {
  currentCartridge: CartridgeSpec;
  isMetric: boolean;
  allPresets?: Record<string, CartridgeSpec>;
  customCartridges?: Record<string, CartridgeSpec>;
}

export const SetbackModal: React.FC<SetbackModalProps> = ({ 
  currentCartridge, 
  isMetric,
  allPresets = CARTRIDGE_PRESETS,
  customCartridges = {}
}) => {
  const [parentCaliberKey, setParentCaliberKey] = useState<string>('308_win');
  const [isPickerOpen, setIsPickerOpen] = useState<boolean>(false);
  const oldSpec = allPresets[parentCaliberKey] || allPresets['308_win'] || CARTRIDGE_PRESETS['308_win'];
  const newSpec = currentCartridge;

  const result = analyzeSetbackFrontend(oldSpec, newSpec);
  const oldChamber = resolveChamberSpec(oldSpec);
  const newChamber = resolveChamberSpec(newSpec);

  const fmt = (valInches: number) => {
    if (isMetric) return (valInches * 25.4).toFixed(2) + ' mm';
    return valInches.toFixed(3) + '"';
  };

  // Build dual-contour chamber SVG overlay matching the exact profiles analyzed by analyzeSetback
  const zMax = Math.max(
    oldChamber.chamber_length + oldChamber.freebore_length + 0.15,
    newChamber.chamber_length + newChamber.freebore_length + 0.15,
    0.5
  );
  const rMax = Math.max(
    oldChamber.chamber_rim_dia,
    newChamber.chamber_rim_dia,
    oldChamber.chamber_base_dia,
    newChamber.chamber_base_dia,
    0.4
  ) / 2;
  const scaleX = 560 / zMax;
  const scaleY = 90 / rMax;
  const scale = Math.min(220, scaleX, scaleY);
  const originX = 50;
  const centerY = 110;
  const steps = 140;
  const dz = zMax / steps;

  let oldTopPath = `M ${originX} ${centerY}`;
  let newTopPath = `M ${originX} ${centerY}`;

  for (let i = 0; i <= steps; i++) {
    const z = i * dz;
    const rOld = getChamberRadiusAt(oldSpec, z, oldChamber) * scale;
    const rNew = getChamberRadiusAt(newSpec, z, newChamber) * scale;
    const px = originX + z * scale;

    oldTopPath += ` L ${px} ${centerY - rOld}`;
    newTopPath += ` L ${px} ${centerY - rNew}`;
  }

  return (
    <div style={{
      width: '100%',
      height: '100%',
      background: 'var(--bg-primary)',
      padding: '24px',
      overflowY: 'auto',
      display: 'flex',
      flexDirection: 'column',
      gap: '20px'
    }}>
      {/* Header Banner */}
      <div style={{
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'space-between',
        background: 'var(--bg-secondary)',
        border: '1px solid var(--border-color)',
        borderRadius: '8px',
        padding: '16px 20px'
      }}>
        <div>
          <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
            <Scale size={20} color="var(--cad-cyan)" />
            <h2 style={{ fontSize: '18px', fontWeight: 700, color: '#fff' }}>
              Chamber Re-chambering & Barrel Set-Back Analyzer
            </h2>
          </div>
          <div style={{ fontSize: '12px', color: 'var(--text-secondary)', marginTop: '4px' }}>
            Determine whether an existing rifle barrel chamber can be cleaned up by your new wildcat reamer or if the barrel must be set back.
          </div>
        </div>

        {/* Existing Chamber Caliber Selector */}
        <div style={{ display: 'flex', alignItems: 'center', gap: '8px', background: 'var(--bg-tertiary)', padding: '6px 12px', borderRadius: '6px', border: '1px solid var(--border-color)' }}>
          <span style={{ fontSize: '12px', color: 'var(--text-secondary)', fontWeight: 600 }}>Existing Chamber:</span>
          <div
            onClick={() => setIsPickerOpen(true)}
            style={{
              background: '#111317',
              color: '#fff',
              border: '1px solid var(--border-color)',
              borderRadius: '4px',
              padding: '4px 10px',
              fontSize: '12px',
              cursor: 'pointer',
              display: 'flex',
              alignItems: 'center',
              gap: '8px',
            }}
          >
            <span>{oldSpec.name}</span>
            <Search size={13} color="#94a3b8" />
          </div>
          <button
            type="button"
            onClick={() => setIsPickerOpen(true)}
            style={{
              background: 'rgba(79, 143, 214, 0.12)',
              border: '1px solid rgba(79, 143, 214, 0.3)',
              borderRadius: '4px',
              color: 'var(--cad-cyan)',
              padding: '4px 10px',
              fontSize: '11px',
              fontWeight: 600,
              cursor: 'pointer',
            }}
          >
            Browse...
          </button>
        </div>
      </div>

      {/* Result Card: Clean vs Setback vs Infeasible */}
      <div style={{
        background: result.can_rechamber_clean
          ? 'rgba(63, 185, 80, 0.12)'
          : !result.rechamber_feasible
          ? 'rgba(239, 68, 68, 0.12)'
          : 'rgba(240, 136, 62, 0.12)',
        border: result.can_rechamber_clean
          ? '1px solid var(--cad-green)'
          : !result.rechamber_feasible
          ? '1px solid #ef4444'
          : '1px solid var(--cad-copper)',
        borderRadius: '8px',
        padding: '16px 20px',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'space-between'
      }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: '14px' }}>
          {result.can_rechamber_clean ? (
            <CheckCircle2 size={32} color="var(--cad-green)" />
          ) : (
            <AlertTriangle size={32} color={!result.rechamber_feasible ? '#ef4444' : 'var(--cad-copper)'} />
          )}
          <div>
            <div style={{
              fontSize: '16px',
              fontWeight: 700,
              color: result.can_rechamber_clean
                ? 'var(--cad-green)'
                : !result.rechamber_feasible
                ? '#ef4444'
                : 'var(--cad-copper)'
            }}>
              {result.can_rechamber_clean
                ? 'DIRECT CLEAN-UP POSSIBLE (NO SET-BACK REQUIRED)'
                : !result.rechamber_feasible
                ? 'RECHAMBERING NOT FEASIBLE (BARREL REPLACEMENT REQUIRED)'
                : `BARREL SET-BACK REQUIRED: ${result.required_setback_inches.toFixed(3)}" (${result.required_setback_mm.toFixed(2)} mm)`}
            </div>
            <div style={{ fontSize: '12px', color: 'var(--text-secondary)', marginTop: '2px' }}>
              {result.can_rechamber_clean
                ? `The new reamer for ${newSpec.name} is larger in all dimensions than ${oldSpec.name}. It will completely clean up the old chamber walls.`
                : !result.rechamber_feasible
                ? result.infeasible_reason || `The existing ${oldSpec.name} barrel cannot be cleanly rechambered to ${newSpec.name}.`
                : `The existing ${oldSpec.name} chamber has sections wider than the new ${newSpec.name} reamer. To clean up completely, the barrel must be faced off by ${result.required_setback_inches.toFixed(3)}" and re-threaded.`}
            </div>
          </div>
        </div>

        <div style={{ textAlign: 'right', fontFamily: 'var(--font-mono)' }}>
          <div style={{ fontSize: '11px', color: 'var(--text-muted)' }}>PROJECTED SET-BACK</div>
          <div style={{ fontSize: '20px', fontWeight: 700, color: !result.rechamber_feasible ? '#ef4444' : '#fff' }}>
            {!result.rechamber_feasible ? 'N/A' : fmt(result.required_setback_inches)}
          </div>
        </div>
      </div>

      {/* Visual Overlay Schematic */}
      <div style={{
        background: 'var(--bg-secondary)',
        border: '1px solid var(--border-color)',
        borderRadius: '8px',
        padding: '16px'
      }}>
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: '12px' }}>
          <span style={{ fontSize: '12px', fontWeight: 700, color: 'var(--cad-cyan)' }}>
            SUPERIMPOSED CHAMBER OVERLAY SCHEMATIC
          </span>
          <div style={{ display: 'flex', alignItems: 'center', gap: '16px', fontSize: '11px', fontFamily: 'var(--font-mono)' }}>
            <span style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
              <span style={{ width: '12px', height: '3px', background: 'var(--cad-copper)' }} />
              Existing: {oldSpec.name}
            </span>
            <span style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
              <span style={{ width: '12px', height: '3px', background: 'var(--cad-cyan)' }} />
              New Reamer: {newSpec.name}
            </span>
          </div>
        </div>

        <div style={{ width: '100%', height: '240px', background: '#111317', borderRadius: '6px', border: '1px solid #1c2638', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
          <svg width="680" height="220" viewBox="0 0 680 220">
            {/* Centerline */}
            <line x1="20" y1={centerY} x2="660" y2={centerY} stroke="#485466" strokeWidth="1" strokeDasharray="10,4,2,4" />

            {/* Existing Chamber (Orange/Amber) */}
            <path d={oldTopPath} fill="none" stroke="var(--cad-copper)" strokeWidth="2.0" strokeDasharray="5,3" />

            {/* New Reamer (Cyan) */}
            <path d={newTopPath} fill="none" stroke="var(--cad-cyan)" strokeWidth="2.2" />
          </svg>
        </div>
      </div>

      {/* Interference Log */}
      {result.interference_locations.length > 0 && (
        <div style={{
          background: 'var(--bg-secondary)',
          border: '1px solid var(--border-color)',
          borderRadius: '8px',
          padding: '16px'
        }}>
          <div style={{ fontSize: '12px', fontWeight: 700, color: 'var(--cad-copper)', marginBottom: '8px' }}>
            UNDERAGE / INTERFERENCE LOCATIONS:
          </div>
          <ul style={{ paddingLeft: '20px', fontSize: '12px', color: 'var(--text-secondary)', fontFamily: 'var(--font-mono)' }}>
            {result.interference_locations.map((item: string, idx: number) => (
              <li key={idx} style={{ marginBottom: '4px' }}>{item}</li>
            ))}
          </ul>
        </div>
      )}

      <CartridgePickerModal
        isOpen={isPickerOpen}
        onClose={() => setIsPickerOpen(false)}
        onSelectCartridge={(cartridge) => {
          setParentCaliberKey(cartridge.id);
          setIsPickerOpen(false);
        }}
        currentSelectedId={parentCaliberKey}
        customCartridges={customCartridges}
        title="Select Existing Barrel Chamber to Re-ream"
      />
    </div>
  );
};
