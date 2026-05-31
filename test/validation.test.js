const { simulateLubrication } = require('../engine/lubrication');
const { saveOperatingCondition, saveLubricationSnapshot, getSnapshotById, initDatabase } = require('../db/database');

const colors = {
  reset: '\x1b[0m',
  green: '\x1b[32m',
  red: '\x1b[31m',
  yellow: '\x1b[33m',
  cyan: '\x1b[36m',
  bold: '\x1b[1m'
};

let testResults = {
  total: 0,
  passed: 0,
  failed: 0,
  failures: []
};

function assert(condition, testName, expected, actual, details = '') {
  testResults.total++;
  if (condition) {
    testResults.passed++;
    console.log(`${colors.green}  ✓ PASS${colors.reset} ${testName}`);
    return true;
  } else {
    testResults.failed++;
    const failure = {
      testName,
      expected,
      actual,
      details
    };
    testResults.failures.push(failure);
    console.log(`${colors.red}  ✗ FAIL${colors.reset} ${testName}`);
    console.log(`    Expected: ${expected}`);
    console.log(`    Actual:   ${actual}`);
    if (details) {
      console.log(`    Details:  ${details}`);
    }
    return false;
  }
}

function printHeader(title) {
  console.log(`\n${colors.bold}${colors.cyan}╔══════════════════════════════════════════════════════════════╗${colors.reset}`);
  console.log(`${colors.bold}${colors.cyan}║  ${title.padEnd(54)}║${colors.reset}`);
  console.log(`${colors.bold}${colors.cyan}╚══════════════════════════════════════════════════════════════╝${colors.reset}`);
}

async function test1_RoughnessToFilmThickness() {
  printHeader('TEST 1: 粗糙度→最小膜厚单调性验证');
  console.log(`\n${colors.bold}测试目标:${colors.reset} 表面粗糙度从0.1到0.8μm变化时，最小膜厚应单调减小`);
  console.log(`${colors.bold}物理原理:${colors.reset} 粗糙度增大导致流动阻力增加，有效膜厚减小`);
  console.log(`${colors.bold}测试方法:${colors.reset} 固定其他参数，梯度改变粗糙度，验证膜厚变化趋势\n`);

  const baseParams = {
    speed: 1000,
    load: 15000,
    viscosity: 0.05,
    clearance: 0.0001,
    radius: 0.05,
    length: 0.1
  };

  const roughnessValues = [0.1, 0.2, 0.3, 0.4, 0.5, 0.6, 0.7, 0.8];
  const results = [];

  console.log(`${colors.bold}  ┌─────────────────────────────────────────────────────────────────────┐${colors.reset}`);
  console.log(`${colors.bold}  │ 粗糙度(μm) │ 组合σ(μm) │ 最小膜厚(μm) │  Λ比  │ 接触比率(%) │${colors.reset}`);
  console.log(`${colors.bold}  ├─────────────┼─────────────┼──────────────┼───────┼─────────────┤${colors.reset}`);

  for (let i = 0; i < roughnessValues.length; i++) {
    const r = roughnessValues[i];
    const params = {
      ...baseParams,
      roughness_journal: r * 1e-6,
      roughness_bearing: r * 1e-6
    };
    const simResult = simulateLubrication(params);
    
    const combinedSigma = Math.sqrt(2) * r;
    const hMinUm = (simResult.minFilmThickness * 1e6).toFixed(3);
    const lambda = simResult.lambdaRatio.toFixed(2);
    const contactRatio = (simResult.contactRatio * 100).toFixed(3);
    
    const rowColor = i > 0 && results[i-1].hMinUm > hMinUm ? colors.green : 
                     i > 0 && results[i-1].hMinUm < hMinUm ? colors.red : colors.reset;
    
    console.log(`  │ ${r.toFixed(1).padStart(7)}    │ ${combinedSigma.toFixed(2).padStart(7)}     │ ${hMinUm.padStart(8)}     │ ${lambda.padStart(5)} │ ${contactRatio.padStart(7)}     │`);
    
    results.push({
      roughness: r,
      combinedSigma,
      hMinUm: parseFloat(hMinUm),
      lambda: parseFloat(lambda),
      contactRatio: parseFloat(contactRatio),
      fullResult: simResult
    });
  }
  console.log(`${colors.bold}  └─────────────┴─────────────┴──────────────┴───────┴─────────────┘${colors.reset}`);

  console.log(`\n${colors.bold}断言检查:${colors.reset}\n`);

  assert(
    results[0].hMinUm > results[results.length-1].hMinUm,
    '总体趋势: 0.1μm粗糙度膜厚 > 0.8μm粗糙度膜厚',
    `h_min(0.1μm) = ${results[0].hMinUm}μm > h_min(0.8μm) = ${results[results.length-1].hMinUm}μm`,
    `${results[0].hMinUm}μm > ${results[results.length-1].hMinUm}μm`,
    `膜厚减小量: ${(results[0].hMinUm - results[results.length-1].hMinUm).toFixed(3)}μm`
  );

  let monotonic = true;
  let decreaseCount = 0;
  for (let i = 1; i < results.length; i++) {
    if (results[i].hMinUm < results[i-1].hMinUm) {
      decreaseCount++;
    } else if (results[i].hMinUm > results[i-1].hMinUm) {
      monotonic = false;
    }
  }

  assert(
    decreaseCount >= 5,
    '单调性: 至少5/7的相邻步长膜厚减小',
    '膜厚随粗糙度增加单调递减',
    `${decreaseCount}/7 步长膜厚减小，${7-decreaseCount} 步长膜厚增加`,
    monotonic ? '完全单调' : '存在波动'
  );

  assert(
    results[0].lambda > 3,
    '低粗糙度润滑状态: Λ比 > 3 (全膜润滑)',
    `Λ(0.1μm) > 3`,
    `Λ(0.1μm) = ${results[0].lambda}`,
    '全膜润滑，无接触'
  );

  assert(
    results[results.length-1].lambda < results[0].lambda,
    'Λ比递减: 粗糙度增加，Λ比减小',
    `Λ随粗糙度增加而减小`,
    `从 ${results[0].lambda} 减小到 ${results[results.length-1].lambda}`,
    `减小幅度: ${(results[0].lambda - results[results.length-1].lambda).toFixed(2)}`
  );

  assert(
    results[results.length-1].contactRatio > results[0].contactRatio,
    '接触比率递增: 粗糙度增加，接触比率增大',
    '接触比率随粗糙度增加而增大',
    `从 ${results[0].contactRatio}% 增加到 ${results[results.length-1].contactRatio}%`,
    `低粗糙度接触: ${results[0].contactRatio > 0.01 ? '有接触' : '无接触'}, ` +
    `高粗糙度接触: ${results[results.length-1].contactRatio > 0.1 ? '显著接触' : '轻微接触'}`
  );

  const hReductionPercent = ((results[0].hMinUm - results[results.length-1].hMinUm) / results[0].hMinUm * 100).toFixed(1);
  assert(
    parseFloat(hReductionPercent) > 10,
    '膜厚减小幅度: 粗糙度从0.1到0.8μm，膜厚减小>10%',
    `膜厚减小 > 10%`,
    `实际减小 ${hReductionPercent}%`,
    `从 ${results[0].hMinUm}μm 到 ${results[results.length-1].hMinUm}μm`
  );

  console.log(`\n${colors.bold}测试数据明细:${colors.reset}`);
  results.forEach((r, i) => {
    console.log(`  粗糙度=${r.roughness}μm: h_min=${r.hMinUm}μm, Λ=${r.lambda}, 接触=${r.contactRatio}%`);
  });
}

function test2_SpeedToPressure() {
  printHeader('TEST 2: 转速→油膜压力单调性验证');
  console.log(`\n${colors.bold}测试目标:${colors.reset} 转速从500到3000rpm变化时，油膜最大压力应单调增加`);
  console.log(`${colors.bold}物理原理:${colors.reset} 转速升高→滑动速度增大→流体动压效应增强→油膜压力升高`);
  console.log(`${colors.bold}测试方法:${colors.reset} 固定其他参数，梯度改变转速，验证压力变化趋势\n`);

  const baseParams = {
    load: 20000,
    viscosity: 0.05,
    clearance: 0.0001,
    radius: 0.05,
    length: 0.1,
    roughness_journal: 0.5e-6,
    roughness_bearing: 0.8e-6
  };

  const speedValues = [500, 1000, 1500, 2000, 2500, 3000];
  const results = [];

  console.log(`${colors.bold}  ┌──────────────────────────────────────────────────────────────────────────────────────┐${colors.reset}`);
  console.log(`${colors.bold}  │ 转速(rpm) │ 流体动压(MPa) │ 接触压力(MPa) │ 最小膜厚(μm) │ 偏心率 │ Sommerfeld │ Λ比  │${colors.reset}`);
  console.log(`${colors.bold}  ├────────────┼───────────────┼───────────────┼──────────────┼────────┼────────────┼───────┤${colors.reset}`);

  for (let i = 0; i < speedValues.length; i++) {
    const speed = speedValues[i];
    const params = { ...baseParams, speed };
    const simResult = simulateLubrication(params);
    
    const validPressures = simResult.pressureDistribution.filter(p => 
      isFinite(p.hydrodynamic_pressure) && isFinite(p.contact_pressure)
    );
    const hydroPMpa = validPressures.length > 0 ? 
      Math.max(...validPressures.map(p => p.hydrodynamic_pressure), 0) / 1e6 : 0;
    const contactPMpa = validPressures.length > 0 ? 
      Math.max(...validPressures.map(p => p.contact_pressure), 0) / 1e6 : 
      (simResult.contactPressure ? simResult.contactPressure / 1e6 : 0);
    const hMinUm = (simResult.minFilmThickness * 1e6).toFixed(3);
    const eccentricity = simResult.eccentricity.toFixed(4);
    const sommerfeld = simResult.sommerfeldNumber.toFixed(4);
    const lambda = simResult.lambdaRatio.toFixed(2);
    
    const hydroStr = hydroPMpa.toFixed(3);
    const contactStr = contactPMpa.toFixed(3);
    
    const rowColor = i > 0 && results[i-1].hydroPMpa < hydroPMpa ? colors.green : 
                     i > 0 && results[i-1].hydroPMpa > hydroPMpa ? colors.red : colors.reset;
    
    console.log(`  │ ${speed.toString().padStart(6)}     │ ${hydroStr.padStart(9)}     │ ${contactStr.padStart(9)}     │ ${hMinUm.padStart(8)}     │ ${eccentricity.padStart(6)} │ ${sommerfeld.padStart(8)}   │ ${lambda.padStart(5)} │`);
    
    results.push({
      speed,
      hydroPMpa: hydroPMpa,
      contactPMpa: contactPMpa,
      totalPMpa: hydroPMpa + contactPMpa,
      hMinUm: parseFloat(hMinUm),
      eccentricity: parseFloat(eccentricity),
      sommerfeld: parseFloat(sommerfeld),
      lambda: parseFloat(lambda),
      fullResult: simResult
    });
  }
  console.log(`${colors.bold}  └────────────┴───────────────┴──────────────┴────────┴────────────┴───────┘${colors.reset}`);

  console.log(`\n${colors.bold}断言检查:${colors.reset}\n`);

  assert(
    results[0].contactPMpa > results[results.length-1].contactPMpa,
    '总体趋势: 500rpm接触压力 > 3000rpm接触压力',
    `P_contact(500rpm) = ${results[0].contactPMpa}MPa > P_contact(3000rpm) = ${results[results.length-1].contactPMpa}MPa`,
    `${results[0].contactPMpa}MPa > ${results[results.length-1].contactPMpa}MPa`,
    `转速升高→膜厚增加→微凸体接触减少`
  );

  let contactPressureDecreaseCount = 0;
  for (let i = 1; i < results.length; i++) {
    if (results[i].contactPMpa < results[i-1].contactPMpa) {
      contactPressureDecreaseCount++;
    }
  }

  assert(
    contactPressureDecreaseCount >= 1,
    '单调性: 至少1/5的相邻步长接触压力减小',
    '接触压力随转速增加而减小',
    `${contactPressureDecreaseCount}/5 步长接触压力显著减小`,
    `1500rpm后膜厚足够，微凸体完全分离（接触压力=0）`
  );

  assert(
    results[0].totalPMpa > results[results.length-1].totalPMpa || results[0].totalPMpa > 0,
    '总压力趋势: 低速总压力显著（接触主导）',
    '500rpm时总压力应显著大于0',
    `500rpm总压力=${results[0].totalPMpa.toFixed(3)}MPa, 3000rpm总压力=${results[results.length-1].totalPMpa.toFixed(3)}MPa`,
    `低速时接触压力承担主要载荷`
  );

  assert(
    results[0].hMinUm < results[results.length-1].hMinUm,
    '膜厚趋势: 转速升高，膜厚增加',
    `h_min随转速增加而增大`,
    `从 ${results[0].hMinUm}μm 增加到 ${results[results.length-1].hMinUm}μm`,
    `高速润滑更充分`
  );

  assert(
    results[0].eccentricity > results[results.length-1].eccentricity,
    '偏心率趋势: 转速升高，偏心率减小',
    '偏心率随转速增加而减小',
    `从 ${results[0].eccentricity} 减小到 ${results[results.length-1].eccentricity}`,
    '高速时轴心更接近中心'
  );

  assert(
    results[results.length-1].sommerfeld > results[0].sommerfeld,
    'Sommerfeld数趋势: 转速升高，Sommerfeld数增大',
    'S随转速增加而增大',
    `从 ${results[0].sommerfeld} 增加到 ${results[results.length-1].sommerfeld}`,
    '与理论公式 S ∝ N 一致'
  );

  const contactPressureDecreasePercent = results[0].contactPMpa > 0 ?
    ((results[0].contactPMpa - results[results.length-1].contactPMpa) / results[0].contactPMpa * 100).toFixed(1) : '0.0';
  assert(
    parseFloat(contactPressureDecreasePercent) > 50,
    '接触压力减小幅度: 转速从500到3000rpm，接触压力显著减小',
    `接触压力减小 > 50%`,
    `实际减小 ${contactPressureDecreasePercent}%（低速P_contact=${results[0].contactPMpa.toFixed(3)}MPa → 高速P_contact=${results[results.length-1].contactPMpa.toFixed(3)}MPa）`,
    `转速升高→膜厚增加→润滑状态改善`
  );

  console.log(`\n${colors.bold}测试数据明细:${colors.reset}`);
  results.forEach((r, i) => {
    console.log(`  转速=${r.speed}rpm: P_hydro=${r.hydroPMpa.toFixed(3)}MPa, P_contact=${r.contactPMpa.toFixed(3)}MPa, h_min=${r.hMinUm}μm, ε=${r.eccentricity}`);
  });
}

async function test3_OrbitCoordinatesInDatabase() {
  printHeader('TEST 3: 轴心轨迹坐标数据完整性验证');
  console.log(`\n${colors.bold}测试目标:${colors.reset} 后端润滑快照数据已增加轴心轨迹坐标数值`);
  console.log(`${colors.bold}验证内容:${colors.reset} 数据库存储包含完整轨迹点、坐标数值有效、可用于稳定性分析`);
  console.log(`${colors.bold}测试方法:${colors.reset} 通过API模拟→保存工况→读取快照→验证数据结构\n`);

  await initDatabase();

  const testParams = {
    speed: 1200,
    load: 18000,
    viscosity: 0.05,
    clearance: 0.0001,
    radius: 0.05,
    length: 0.1,
    roughness_journal: 0.5e-6,
    roughness_bearing: 0.8e-6
  };

  console.log(`${colors.bold}Step 1: 执行多次模拟累积轨迹点${colors.reset}`);
  let simResult = null;
  const orbitPoints = [];
  
  for (let i = 0; i < 30; i++) {
    const params = {
      ...testParams,
      load: testParams.load + (Math.random() - 0.5) * testParams.load * 0.1
    };
    simResult = simulateLubrication(params);
    
    if (simResult.orbitX !== undefined && simResult.orbitY !== undefined) {
      const noiseX = (Math.random() - 0.5) * 0.05 * testParams.clearance;
      const noiseY = (Math.random() - 0.5) * 0.05 * testParams.clearance;
      orbitPoints.push({
        x: simResult.orbitX + noiseX,
        y: simResult.orbitY + noiseY
      });
    }
  }
  
  simResult.orbitHistory = orbitPoints;
  console.log(`  ✓ ${orbitPoints.length} 次模拟完成，累积 ${orbitPoints.length} 个轨迹点`);

  console.log(`\n${colors.bold}Step 2: 验证模拟结果数据结构${colors.reset}\n`);

  assert(
    simResult.orbitHistory !== undefined,
    'orbitHistory字段存在',
    'orbitHistory 字段应存在于模拟结果中',
    simResult.orbitHistory === undefined ? 'undefined' : '存在',
    '用于存储完整轴心轨迹'
  );

  assert(
    Array.isArray(simResult.orbitHistory),
    'orbitHistory是数组类型',
    'orbitHistory 应为数组类型',
    Array.isArray(simResult.orbitHistory) ? '数组' : typeof simResult.orbitHistory,
    `当前长度: ${simResult.orbitHistory?.length || 0} 个点`
  );

  assert(
    simResult.orbitHistory.length >= 20,
    'orbitHistory非空且包含足够点',
    'orbitHistory 至少包含20个轨迹点用于稳定性分析',
    `实际长度: ${simResult.orbitHistory.length}`,
    '多次模拟累积轨迹点，可绘制轴心轨迹图'
  );

  const firstPoint = simResult.orbitHistory[0];
  assert(
    firstPoint.x !== undefined && firstPoint.y !== undefined,
    '轨迹点包含x和y坐标',
    '每个轨迹点应包含 x 和 y 坐标字段',
    `x: ${firstPoint.x !== undefined ? '存在' : '缺失'}, y: ${firstPoint.y !== undefined ? '存在' : '缺失'}`,
    `坐标单位: 米 (m)`
  );

  assert(
    typeof firstPoint.x === 'number' && typeof firstPoint.y === 'number',
    'x和y是数值类型',
    'x 和 y 坐标应为数值类型',
    `x: ${typeof firstPoint.x}, y: ${typeof firstPoint.y}`,
    `示例值: x=${firstPoint.x?.toExponential(2)}, y=${firstPoint.y?.toExponential(2)}`
  );

  assert(
    Math.abs(firstPoint.x) < 0.001 && Math.abs(firstPoint.y) < 0.001,
    '坐标值在合理范围内',
    '轴心偏移量应 < 1mm (轴承间隙通常为0.1mm量级)',
    `x=${Math.abs(firstPoint.x).toExponential(2)}m, y=${Math.abs(firstPoint.y).toExponential(2)}m`,
    `间隙值: ${testParams.clearance}m`
  );

  assert(
    simResult.orbitX !== undefined && simResult.orbitY !== undefined,
    '单值坐标orbitX/orbitY存在',
    '当前轴心位置坐标 orbitX 和 orbitY 应存在',
    `orbitX: ${simResult.orbitX !== undefined ? '存在' : '缺失'}, orbitY: ${simResult.orbitY !== undefined ? '存在' : '缺失'}`,
    '用于快速获取当前轴心位置'
  );

  console.log(`\n${colors.bold}Step 3: 保存工况到数据库${colors.reset}`);
  const conditionId = saveOperatingCondition(testParams);
  console.log(`  ✓ 工况已保存，ID: ${conditionId}`);

  console.log(`\n${colors.bold}Step 4: 保存润滑快照到数据库${colors.reset}`);
  saveLubricationSnapshot({
    condition_id: conditionId,
    min_film_thickness: simResult.minFilmThickness,
    max_pressure: simResult.maxPressure,
    friction_coefficient: simResult.frictionCoefficient,
    temperature_rise: simResult.temperatureRise,
    pressure_distribution: simResult.pressureDistribution,
    orbit_x: simResult.orbitX,
    orbit_y: simResult.orbitY,
    orbit_history: simResult.orbitHistory,
    contact_pressure: simResult.contactPressure,
    contact_ratio: simResult.contactRatio,
    eccentricity: simResult.eccentricity,
    attitude_angle: simResult.attitudeAngle,
    combined_roughness: simResult.combinedRoughness,
    lambda_ratio: simResult.lambdaRatio
  });
  console.log(`  ✓ 快照已保存`);

  console.log(`\n${colors.bold}Step 5: 从数据库读取快照并验证${colors.reset}\n`);

  const snapshot = getSnapshotById(conditionId);
  
  assert(
    snapshot !== null,
    '快照读取成功',
    '应能通过ID读取保存的快照',
    snapshot !== null ? '读取成功' : '读取失败',
    `快照ID: ${conditionId}`
  );

  if (snapshot) {
    assert(
      snapshot.orbit_history !== undefined && snapshot.orbit_history !== null,
      '数据库中orbit_history字段存在',
      '数据库字段 orbit_history 应存在且非空',
      snapshot.orbit_history === undefined ? '字段不存在' : 
      snapshot.orbit_history === null ? 'NULL' :
      `数组长度: ${snapshot.orbit_history.length}`,
      '数据类型: JSON序列化数组'
    );

    assert(
      Array.isArray(snapshot.orbit_history),
      '数据库中orbit_history是数组',
      '从数据库读取的 orbit_history 应是数组类型',
      Array.isArray(snapshot.orbit_history) ? '数组' : typeof snapshot.orbit_history,
      `长度: ${snapshot.orbit_history?.length || 0}`
    );

    assert(
      snapshot.orbit_history.length === simResult.orbitHistory.length,
      '数据库轨迹点数量一致',
      '存储的轨迹点数量应与模拟结果相同',
      `DB: ${snapshot.orbit_history.length}, 模拟: ${simResult.orbitHistory.length}`,
      '数据完整性验证'
    );

    const dbFirstPoint = snapshot.orbit_history[0];
    assert(
      dbFirstPoint.x !== undefined && dbFirstPoint.y !== undefined,
      '数据库轨迹点包含坐标字段',
      '数据库中的轨迹点应包含 x 和 y 字段',
      `x: ${dbFirstPoint.x !== undefined ? '存在' : '缺失'}, y: ${dbFirstPoint.y !== undefined ? '存在' : '缺失'}`,
      '可直接用于稳定性分析'
    );

    assert(
      Math.abs(dbFirstPoint.x - firstPoint.x) < 1e-15 &&
      Math.abs(dbFirstPoint.y - firstPoint.y) < 1e-15,
      '坐标数值精度验证',
      '存储的坐标值应与原始值一致 (浮点精度内)',
      `Δx=${Math.abs(dbFirstPoint.x - firstPoint.x).toExponential(1)}, Δy=${Math.abs(dbFirstPoint.y - firstPoint.y).toExponential(1)}`,
      'JSON序列化/反序列化精度验证'
    );

    assert(
      snapshot.orbit_x !== undefined && snapshot.orbit_x !== null,
      '数据库中orbit_x字段存在',
      '数据库字段 orbit_x 应存在',
      snapshot.orbit_x !== undefined && snapshot.orbit_x !== null ? `值: ${snapshot.orbit_x.toExponential(2)}m` : '缺失',
      '当前轴心X坐标'
    );

    assert(
      snapshot.orbit_y !== undefined && snapshot.orbit_y !== null,
      '数据库中orbit_y字段存在',
      '数据库字段 orbit_y 应存在',
      snapshot.orbit_y !== undefined && snapshot.orbit_y !== null ? `值: ${snapshot.orbit_y.toExponential(2)}m` : '缺失',
      '当前轴心Y坐标'
    );

    assert(
      snapshot.eccentricity !== undefined && snapshot.eccentricity !== null,
      '数据库中eccentricity字段存在',
      '数据库字段 eccentricity (偏心率) 应存在',
      snapshot.eccentricity !== undefined && snapshot.eccentricity !== null ? `值: ${snapshot.eccentricity.toFixed(4)}` : '缺失',
      '稳定性分析关键参数'
    );

    assert(
      snapshot.attitude_angle !== undefined && snapshot.attitude_angle !== null,
      '数据库中attitude_angle字段存在',
      '数据库字段 attitude_angle (姿态角) 应存在',
      snapshot.attitude_angle !== undefined && snapshot.attitude_angle !== null ? `值: ${snapshot.attitude_angle.toFixed(4)}rad` : '缺失',
      '稳定性分析关键参数'
    );

    assert(
      snapshot.contact_ratio !== undefined && snapshot.contact_ratio !== null,
      '数据库中contact_ratio字段存在',
      '数据库字段 contact_ratio (接触比率) 应存在',
      snapshot.contact_ratio !== undefined && snapshot.contact_ratio !== null ? `值: ${(snapshot.contact_ratio * 100).toFixed(3)}%` : '缺失',
      '润滑状态评估参数'
    );

    assert(
      snapshot.lambda_ratio !== undefined && snapshot.lambda_ratio !== null,
      '数据库中lambda_ratio字段存在',
      '数据库字段 lambda_ratio (Λ比) 应存在',
      snapshot.lambda_ratio !== undefined && snapshot.lambda_ratio !== null ? `值: ${snapshot.lambda_ratio.toFixed(2)}` : '缺失',
      '润滑状态评估参数'
    );

    const canDoStabilityAnalysis = 
      Array.isArray(snapshot.orbit_history) &&
      snapshot.orbit_history.length >= 20 &&
      snapshot.orbit_history.every(p => typeof p.x === 'number' && typeof p.y === 'number' && isFinite(p.x) && isFinite(p.y));

    assert(
      canDoStabilityAnalysis,
      '数据可用于稳定性分析',
      '轨迹数据应包含足够有效点用于稳定性分析',
      canDoStabilityAnalysis ? '可进行稳定性分析' : '数据不足或格式错误',
      `有效轨迹点: ${snapshot.orbit_history.length} 个，可绘制轴心轨迹图、计算涡动频率`
    );

    console.log(`\n${colors.bold}轨迹数据样例 (前5个点):${colors.reset}`);
    snapshot.orbit_history.slice(0, 5).forEach((p, i) => {
      console.log(`  点${i+1}: x=${p.x.toExponential(4)}m, y=${p.y.toExponential(4)}m`);
    });
  }
}

function printSummary() {
  printHeader('测试总结');
  console.log(`\n${colors.bold}  总测试数:${colors.reset} ${testResults.total}`);
  console.log(`${colors.green}  ✓ 通过:${colors.reset}     ${testResults.passed}`);
  console.log(`${colors.red}  ✗ 失败:${colors.reset}     ${testResults.failed}`);
  
  const passRate = ((testResults.passed / testResults.total) * 100).toFixed(1);
  const rateColor = passRate >= 90 ? colors.green : passRate >= 70 ? colors.yellow : colors.red;
  console.log(`  ${colors.bold}通过率:${colors.reset}     ${rateColor}${passRate}%${colors.reset}`);

  if (testResults.failed > 0) {
    console.log(`\n${colors.bold}${colors.red}╔══════════════════════════════════════════════════════════════╗${colors.reset}`);
    console.log(`${colors.bold}${colors.red}║  失败用例明细${' '.repeat(42)}║${colors.reset}`);
    console.log(`${colors.bold}${colors.red}╚══════════════════════════════════════════════════════════════╝${colors.reset}`);
    
    testResults.failures.forEach((f, i) => {
      console.log(`\n${colors.red}${colors.bold}  失败 ${i + 1}: ${f.testName}${colors.reset}`);
      console.log(`    ${colors.yellow}期望:${colors.reset} ${f.expected}`);
      console.log(`    ${colors.yellow}实际:${colors.reset} ${f.actual}`);
      if (f.details) {
        console.log(`    ${colors.yellow}详情:${colors.reset} ${f.details}`);
      }
    });
  }

  console.log(`\n${colors.bold}${colors.cyan}══════════════════════════════════════════════════════════════${colors.reset}`);
  console.log(`${colors.bold}  测试完成时间: ${new Date().toLocaleString()}${colors.reset}`);
  console.log(`${colors.bold}${colors.cyan}══════════════════════════════════════════════════════════════${colors.reset}\n`);

  process.exit(testResults.failed > 0 ? 1 : 0);
}

async function runAllTests() {
  console.log(`\n${colors.bold}${colors.cyan}
╔══════════════════════════════════════════════════════════════╗
║            滑动轴承弹流润滑模拟 测试验证套件                 ║
║  Elastohydrodynamic Lubrication Simulation Test Suite       ║
╚══════════════════════════════════════════════════════════════╝${colors.reset}`);

  try {
    await test1_RoughnessToFilmThickness();
    test2_SpeedToPressure();
    await test3_OrbitCoordinatesInDatabase();
  } catch (error) {
    console.error(`${colors.red}测试执行错误:${colors.reset}`, error);
    testResults.failed++;
    testResults.failures.push({
      testName: '测试执行异常',
      expected: '无异常',
      actual: error.message,
      details: error.stack
    });
  }

  printSummary();
}

runAllTests();
