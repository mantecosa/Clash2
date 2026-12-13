import test from 'node:test';
import assert from 'node:assert/strict';
import {
  isKayKitModelKind,
  resolveKayKitTemplateKey,
  selectKayKitClips,
  computeKayKitNormalization,
  computeKayKitWalkTimeScale,
  computeArcaneOrbFlightPose,
  computeCrossbowBoltFlightPose,
  computeWeaponSpawnOrigin,
  computeWorldProjectilePoint,
  isDedicatedRangedClip,
  sanitizeDeckIds,
  selectLightningTargets,
  computeUnitSpellModifiers,
  isBlenderWidgetObject,
  stripRootMotionPositionTracks,
  selectDragonClips,
  computeDragonNormalization,
  selectClassicSkeletonClips,
  findRigifyBoneByNameOrPrefix,
  RIGIFY_STONE_GOLEM_BONES,
  KAYKIT_SCALE_FACTOR,
  KAYKIT_MINION_SCALE_FACTOR,
  CLASSIC_SKELETON_SCALE_FACTOR,
  STONE_GOLEM_SCALE_FACTOR,
  STONE_GOLEM_STRIDE_MULT,
  computeStoneGolemStridePulse,
  ARCANE_ORB_SCALE_FACTOR,
  ARCANE_IMPACT_BASE_SCALE,
  DRAGON_SPAN_FACTOR,
  DRAGON_FLIGHT_Y
} from './kaykitHelpers';

test('isKayKitModelKind recognizes all 4 KayKit troops and legacy skeletonguard alias', () => {
  assert.equal(isKayKitModelKind('skeletonguard'), true);
  assert.equal(isKayKitModelKind('skeleton_warrior'), true);
  assert.equal(isKayKitModelKind('skeleton_mage'), true);
  assert.equal(isKayKitModelKind('skeleton_rogue'), true);
  assert.equal(isKayKitModelKind('skeleton_minion'), true);
  assert.equal(isKayKitModelKind('fungus'), false);
  assert.equal(isKayKitModelKind('zombie'), false);
  assert.equal(isKayKitModelKind('dragon'), false);
});

test('resolveKayKitTemplateKey maps cardIds and modelKinds cleanly', () => {
  assert.equal(resolveKayKitTemplateKey('skeletonguard'), 'skeleton_warrior');
  assert.equal(resolveKayKitTemplateKey('skeleton_guard'), 'skeleton_warrior');
  assert.equal(resolveKayKitTemplateKey('skeleton_warrior'), 'skeleton_warrior');
  assert.equal(resolveKayKitTemplateKey('skeleton_mage'), 'skeleton_mage');
  assert.equal(resolveKayKitTemplateKey('skeleton_rogue'), 'skeleton_rogue');
  assert.equal(resolveKayKitTemplateKey('skeleton_minion'), 'skeleton_minion');
  assert.equal(resolveKayKitTemplateKey('fungus'), null);
  assert.equal(resolveKayKitTemplateKey('dragon'), null);
});

test('selectKayKitClips prioritizes Ranged/Shoot/Aim clips or Idle_Combat/Idle_A and avoids Throw/Interact/Hit/Use_Item for rogue', () => {
  const baseClips = [
    { name: 'Jump_Idle' },
    { name: 'Running_B' },
    { name: 'Walking_A' },
    { name: 'Running_A' },
    { name: 'Idle_A' },
    { name: 'Use_Item' },
    { name: 'Interact' },
    { name: 'Hit_A' },
    { name: 'Throw' }
  ];

  const warrior = selectKayKitClips(baseClips, 'skeleton_warrior');
  assert.equal(warrior.walk?.name, 'Walking_A');
  assert.equal(warrior.idle?.name, 'Idle_A');
  assert.equal(warrior.attack?.name, 'Throw');

  const mage = selectKayKitClips(baseClips, 'skeleton_mage');
  assert.equal(mage.walk?.name, 'Walking_A');
  assert.equal(mage.attack?.name, 'Throw');

  // Without ranged clips, rogue must fall back to upright Idle_A instead of head-bowing Throw/Interact/Hit/Use_Item
  const rogueFallback = selectKayKitClips(baseClips, 'skeleton_rogue');
  assert.equal(rogueFallback.walk?.name, 'Running_A');
  assert.equal(rogueFallback.attack?.name, 'Idle_A');
  assert.equal(isDedicatedRangedClip(rogueFallback.attack?.name), false);

  // If Idle_Combat exists without Ranged/Shoot/Aim, rogue prefers Idle_Combat
  const combatIdleClips = [...baseClips, { name: 'Idle_Combat' }];
  assert.equal(selectKayKitClips(combatIdleClips, 'skeleton_rogue').attack?.name, 'Idle_Combat');

  // With combat ranged clips loaded, rogue picks 1H_Ranged_Shoot -> 2H_Ranged_Shoot -> 1H_Ranged_Aiming
  const rangedClips = [...baseClips, { name: '1H_Ranged_Aiming' }, { name: '1H_Ranged_Shoot' }];
  const rogueShoot = selectKayKitClips(rangedClips, 'skeleton_rogue');
  assert.equal(rogueShoot.attack?.name, '1H_Ranged_Shoot');
  assert.equal(isDedicatedRangedClip(rogueShoot.attack?.name), true);

  const aimingOnly = [...baseClips, { name: '1H_Ranged_Aiming' }];
  assert.equal(selectKayKitClips(aimingOnly, 'skeleton_rogue').attack?.name, '1H_Ranged_Aiming');

  const minion = selectKayKitClips(baseClips, 'skeleton_minion');
  assert.equal(minion.walk?.name, 'Running_A');
});

test('computeKayKitNormalization grounds feet at y=0 and scales minions to ~70% of guard', () => {
  const warriorNorm = computeKayKitNormalization('skeleton_warrior', -0.05, 2.0, 0.1, -0.2);
  assert.ok(Math.abs(warriorNorm.scale - KAYKIT_SCALE_FACTOR / 2.0) < 1e-6);
  assert.ok(Math.abs(warriorNorm.offsetY - 0.05) < 1e-6);

  const minionNorm = computeKayKitNormalization('skeleton_minion', 0, 2.0, 0, 0);
  assert.ok(Math.abs(minionNorm.scale - KAYKIT_MINION_SCALE_FACTOR / 2.0) < 1e-6);
  const ratio = minionNorm.scale / warriorNorm.scale;
  assert.ok(ratio >= 0.65 && ratio <= 0.75, `expected ~0.70 ratio, got ${ratio}`);
});

test('computeKayKitWalkTimeScale slows walk cycle cleanly for tactical march speeds', () => {
  const guardTs = computeKayKitWalkTimeScale('skeleton_warrior', 36);
  const minionTs = computeKayKitWalkTimeScale('skeleton_minion', 48);
  assert.ok(guardTs >= 0.76 && guardTs <= 1.05);
  assert.ok(minionTs >= 0.80 && minionTs <= 1.12);
});

test('arcane orb scale is 30% smaller and flight pose elevates smoothly mid-flight', () => {
  assert.ok(Math.abs(ARCANE_ORB_SCALE_FACTOR - 0.014 * 0.7) < 1e-6);
  assert.ok(Math.abs(ARCANE_IMPACT_BASE_SCALE - 24 * 0.7) < 1e-6);

  const start = computeArcaneOrbFlightPose(100, 300, 100, 200, 0, false);
  const mid = computeArcaneOrbFlightPose(100, 300, 100, 200, 0.5, false);
  const end = computeArcaneOrbFlightPose(100, 300, 100, 200, 1, false);
  assert.equal(start.y, 300);
  assert.equal(end.y, 200);
  assert.ok(mid.heightPx > start.heightPx && mid.heightPx > end.heightPx);
});

test('computeCrossbowBoltFlightPose aims fast along trajectory', () => {
  const boltMid = computeCrossbowBoltFlightPose(100, 400, 140, 300, 0.5, false);
  assert.equal(boltMid.x, 120);
  assert.equal(boltMid.y, 350);
  assert.ok(boltMid.heightPx > 11);
  assert.ok(Math.abs(boltMid.yawRad - Math.atan2(40, -100)) < 1e-6);
});

test('computeWeaponSpawnOrigin and computeWorldProjectilePoint anchor bolts, arcane orbs, and dragon fireballs', () => {
  const charH = 24;
  const boltOrigin = computeWeaponSpawnOrigin(100, 10, 400, 100, 280, charH, 'crossbow_bolt');
  assert.ok(Math.abs(boltOrigin.x - 100) < 1e-6);
  assert.ok(Math.abs(boltOrigin.z - (400 - 0.45 * charH)) < 1e-6);
  assert.equal(boltOrigin.y, 10);

  const orbOrigin = computeWeaponSpawnOrigin(100, 10, 400, 100, 280, charH, 'arcane_orb');
  assert.ok(Math.abs(orbOrigin.z - (400 - 0.35 * charH)) < 1e-6);
  assert.ok(Math.abs(orbOrigin.y - (10 + 0.55 * charH)) < 1e-6);

  const fireOrigin = computeWeaponSpawnOrigin(100, 56, 400, 100, 280, charH, 'dragon_fireball');
  assert.ok(Math.abs(fireOrigin.z - (400 - 0.26 * charH)) < 1e-6);
  assert.equal(fireOrigin.y, 56);

  const orbStart = computeWorldProjectilePoint(orbOrigin.x, orbOrigin.y, orbOrigin.z, 100, 11, 280, 0, 'arcane_orb');
  assert.deepEqual(orbStart, orbOrigin);
  const fireEnd = computeWorldProjectilePoint(fireOrigin.x, fireOrigin.y, fireOrigin.z, 100, 11, 280, 1, 'dragon_fireball');
  assert.ok(Math.abs(fireEnd.x - 100) < 1e-6 && Math.abs(fireEnd.y - 11) < 1e-6 && Math.abs(fireEnd.z - 280) < 1e-6);
});

test('sanitizeDeckIds preserves dragon Legendary card and strips discarded cards', () => {
  const validIds = [
    'skeletons',
    'zombie',
    'stone_golem',
    'balloon',
    'fireball',
    'zap',
    'freeze',
    'rage',
    'poison',
    'lightning',
    'barrel',
    'sade',
    'dragon',
    'skeleton_guard',
    'skeleton_mage',
    'skeleton_rogue',
    'skeleton_minion'
  ];
  const defaultDeck = [
    'skeleton_guard',
    'skeleton_mage',
    'skeleton_rogue',
    'skeleton_minion',
    'sade',
    'skeletons',
    'fireball',
    'zap'
  ];

  const repaired = sanitizeDeckIds(
    ['golem', 'golem3d', 'dragon', 'knight', 'wolf', 'freeze', 'rage', 'poison', 'lightning'],
    validIds,
    defaultDeck
  );
  assert.equal(repaired.length, 8);
  assert.equal(repaired.includes('dragon'), true);
  for (const dropped of ['golem', 'golem3d', 'knight', 'wolf']) {
    assert.equal(repaired.includes(dropped), false);
  }
});

test('selectLightningTargets picks up to 3 highest-HP alive enemies inside 90px radius', () => {
  const candidates = [
    { id: 1, hp: 60, entityType: 'troop', x: 180, y: 200, radius: 6, team: 'red', alive: true },
    { id: 2, hp: 1400, entityType: 'tower', x: 200, y: 180, radius: 22, team: 'red', alive: true },
    { id: 3, hp: 880, entityType: 'troop', x: 165, y: 210, radius: 10.5, team: 'red', alive: true },
    { id: 4, hp: 620, entityType: 'troop', x: 190, y: 225, radius: 9.5, team: 'red', alive: true },
    { id: 5, hp: 2000, entityType: 'tower', x: 180, y: 200, radius: 22, team: 'blue', alive: true },
    { id: 6, hp: 1800, entityType: 'troop', x: 180, y: 200, radius: 10, team: 'red', alive: false },
    { id: 7, hp: 1500, entityType: 'troop', x: 320, y: 200, radius: 10, team: 'red', alive: true }
  ];
  const struck = selectLightningTargets(candidates, 180, 200, 90, 'red', 3);
  assert.deepEqual(
    struck.map((t) => t.id),
    [2, 3, 4]
  );
});

test('computeUnitSpellModifiers handles Freeze paralysis, Rage +35%, and Poison -15% accurately', () => {
  assert.deepEqual(computeUnitSpellModifiers({}), {
    moveMult: 1,
    attackSpeedMult: 1,
    animTimeScaleMult: 1
  });
  assert.deepEqual(computeUnitSpellModifiers({ frozen: true, raged: true }), {
    moveMult: 0,
    attackSpeedMult: 0,
    animTimeScaleMult: 0
  });
  const rage = computeUnitSpellModifiers({ raged: true });
  assert.ok(Math.abs(rage.moveMult - 1.35) < 1e-6);
  assert.ok(Math.abs(rage.attackSpeedMult - 1.35) < 1e-6);
  assert.ok(Math.abs(rage.animTimeScaleMult - 1.35) < 1e-6);

  const poison = computeUnitSpellModifiers({ poisoned: true });
  assert.ok(Math.abs(poison.moveMult - 0.85) < 1e-6);
  assert.equal(poison.attackSpeedMult, 1);

  const both = computeUnitSpellModifiers({ raged: true, poisoned: true });
  assert.ok(Math.abs(both.moveMult - 1.35 * 0.85) < 1e-6);
  assert.ok(Math.abs(both.attackSpeedMult - 1.35) < 1e-6);
});

test('Dragon helpers filter Blender widgets, strip Root/Armature/Pelvis/Hips translation, select aerial clips, and scale to ~1.6 tiles at y=0.85', () => {
  assert.equal(isBlenderWidgetObject('Object_0', ['material_0']), true);
  assert.equal(isBlenderWidgetObject('Circle_0', ['Main_Material_.001']), true);
  assert.equal(isBlenderWidgetObject('WingShape_L', []), true);
  assert.equal(isBlenderWidgetObject('Object_36', ['Main_Material_.001']), false);
  assert.equal(isBlenderWidgetObject('Object_37', ['Eye.001']), false);

  const rawClip = {
    name: 'Action.001',
    tracks: [
      { name: 'Root Bone_149.position' },
      { name: 'Root_Bone_149.position' },
      { name: 'Armature_151.position' },
      { name: 'Pelvis_140.position' },
      { name: 'mixamorigHips.position' },
      { name: 'Root_Bone_149.quaternion' },
      { name: 'Pelvis_140.quaternion' },
      { name: 'Wing1.L_90.quaternion' },
      { name: 'Jaw1_57.quaternion' },
      { name: 'TailBase_32.quaternion' }
    ]
  };
  const stripped = stripRootMotionPositionTracks(rawClip);
  assert.deepEqual(
    stripped.tracks.map((t) => t.name),
    [
      'Root_Bone_149.quaternion',
      'Pelvis_140.quaternion',
      'Wing1.L_90.quaternion',
      'Jaw1_57.quaternion',
      'TailBase_32.quaternion'
    ]
  );

  // Never picks Walk Loop / Run when aerial/action clips exist
  const selectedFromGlb = selectDragonClips([
    { name: 'PoseLib' },
    { name: 'Walk Loop' },
    { name: 'Walk Loop.001' },
    { name: 'Action.001' },
    { name: 'Action.002' }
  ]);
  assert.equal(selectedFromGlb.walk?.name, 'Action.001');
  assert.equal(selectedFromGlb.attack?.name, 'Action.001');

  // Prioritizes explicit fly/hover/glide and fire/attack names case-insensitively
  const selectedNamed = selectDragonClips([
    { name: 'Walk_Cycle' },
    { name: 'Run' },
    { name: 'Dragon_Fly_Glide' },
    { name: 'Dragon_Fire_Attack' }
  ]);
  assert.equal(selectedNamed.walk?.name, 'Dragon_Fly_Glide');
  assert.equal(selectedNamed.attack?.name, 'Dragon_Fire_Attack');

  const norm = computeDragonNormalization(-0.22, 125.68, 88.88, 0, -11.5);
  assert.ok(Math.abs(norm.scale - DRAGON_SPAN_FACTOR / 125.68) < 1e-6);
  assert.ok(Math.abs(norm.offsetY - 0.22) < 1e-6);
  assert.equal(DRAGON_FLIGHT_Y, 0.85);
});

test('Classic Skeleton Giant Tank helpers select Idle/Walk/Attack_1 without *_RM and scale 1.5x Guard/Crossbowman', () => {
  assert.ok(Math.abs(CLASSIC_SKELETON_SCALE_FACTOR - KAYKIT_SCALE_FACTOR * 1.5) < 1e-6);
  assert.equal(isKayKitModelKind('classic_skeleton'), false);

  const clips = selectClassicSkeletonClips([
    { name: 'Run_RM' },
    { name: 'Walk_RM' },
    { name: 'Idle' },
    { name: 'Walk' },
    { name: 'Run' },
    { name: 'Attack_1' },
    { name: 'Attack_2' }
  ]);
  assert.equal(clips.idle?.name, 'Idle');
  assert.equal(clips.walk?.name, 'Walk');
  assert.equal(clips.attack?.name, 'Attack_1');

  const stripped = stripRootMotionPositionTracks({
    name: 'Walk',
    tracks: [
      { name: 'Root.position' },
      { name: 'Hips.position' },
      { name: 'Hips.quaternion' },
      { name: 'UpperArm_L.quaternion' }
    ]
  });
  assert.deepEqual(
    stripped.tracks.map((t) => t.name),
    ['Hips.quaternion', 'UpperArm_L.quaternion']
  );
});

test('Stone Golem helpers match all 12 Rigify DEF-* bones (incl. hands) by exact name or prefix and scale 1.45x Guard', () => {
  assert.ok(Math.abs(STONE_GOLEM_SCALE_FACTOR - KAYKIT_SCALE_FACTOR * 1.45) < 1e-6);
  assert.equal(isKayKitModelKind('stone_golem'), false);
  assert.ok(STONE_GOLEM_STRIDE_MULT > 0.15 && STONE_GOLEM_STRIDE_MULT < 0.35);
  assert.ok(computeStoneGolemStridePulse(Math.PI / 2) > computeStoneGolemStridePulse(0));

  const exactBones = Object.values(RIGIFY_STONE_GOLEM_BONES).map((name) => ({ name }));
  for (const target of Object.values(RIGIFY_STONE_GOLEM_BONES)) {
    const found = findRigifyBoneByNameOrPrefix(exactBones, target);
    assert.equal(found?.name, target);
  }

  const renumberedBones = [
    { name: 'DEF-thigh.L_999' },
    { name: 'DEF-shin.L_998' },
    { name: 'DEF-thigh.R_997' },
    { name: 'DEF-shin.R_996' },
    { name: 'DEF-upper_arm.L_995' },
    { name: 'DEF-forearm.L_994' },
    { name: 'DEF-hand.L_993' },
    { name: 'DEF-upper_arm.R_992' },
    { name: 'DEF-forearm.R_991' },
    { name: 'DEF-hand.R_990' },
    { name: 'DEF-spine.001_989' },
    { name: 'DEF-spine.002_988' }
  ];
  assert.equal(findRigifyBoneByNameOrPrefix(renumberedBones, RIGIFY_STONE_GOLEM_BONES.thighL)?.name, 'DEF-thigh.L_999');
  assert.equal(findRigifyBoneByNameOrPrefix(renumberedBones, RIGIFY_STONE_GOLEM_BONES.handL)?.name, 'DEF-hand.L_993');
  assert.equal(findRigifyBoneByNameOrPrefix(renumberedBones, RIGIFY_STONE_GOLEM_BONES.handR)?.name, 'DEF-hand.R_990');
  assert.equal(findRigifyBoneByNameOrPrefix(renumberedBones, RIGIFY_STONE_GOLEM_BONES.spine001)?.name, 'DEF-spine.001_989');
  assert.equal(findRigifyBoneByNameOrPrefix(renumberedBones, RIGIFY_STONE_GOLEM_BONES.forearmR)?.name, 'DEF-forearm.R_991');
});


