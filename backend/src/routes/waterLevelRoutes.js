import express from 'express';

const router = express.Router();

let latestReading = null;

router.use((req, res, next) => {
    res.setHeader('Access-Control-Allow-Origin', '*');
    res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
    res.setHeader('Access-Control-Allow-Headers', 'Content-Type, X-HydroOS-Bridge-Token');
    res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate, proxy-revalidate');
    if (req.method === 'OPTIONS') return res.sendStatus(204);
    next();
});

router.use(express.json({ limit: '16kb' }));

function parseSerialLine(serialLine) {
    const match = String(serialLine).match(
        /Distance\s+to\s+Water\s*:\s*([0-9]+(?:\.[0-9]+)?)\s*cm[\s\S]*?Water\s+Level\s*:\s*([0-9]+(?:\.[0-9]+)?)\s*cm\s*\(\s*([0-9]+(?:\.[0-9]+)?)\s*%\s*\)/i
    );
    if (!match) return null;
    return {
        distanceCm: Number(match[1]),
        waterLevelCm: Number(match[2]),
        waterPercent: Number(match[3])
    };
}

router.get('/', (req, res) => {
    if (!latestReading) {
        return res.status(503).json({
            ok: false,
            message: 'No water-level reading has been received yet.'
        });
    }
    res.json(latestReading);
});

router.post('/', (req, res) => {
    const body = req.body || {};
    const tankHeightCm = Number(body.tank_height_cm ?? body.tankHeightCm ?? 120);
    const values = typeof body.serialLine === 'string'
        ? parseSerialLine(body.serialLine)
        : body.distance_cm !== undefined
            ? (() => {
                const distanceCm = Number(body.distance_cm);
                if (!Number.isFinite(tankHeightCm) || tankHeightCm <= 0) return null;
                const waterLevelCm = Math.max(0, Math.min(tankHeightCm, tankHeightCm - distanceCm));
                return {
                    distanceCm,
                    waterLevelCm,
                    waterPercent: (waterLevelCm / tankHeightCm) * 100
                };
            })()
            : {
                distanceCm: Number(body.distanceCm),
                waterLevelCm: Number(body.waterLevelCm),
                waterPercent: Number(body.waterPercent)
            };

    if (!values) {
        return res.status(400).json({
            ok: false,
            message: 'serialLine format is invalid. Expected Distance to Water and Water Level values.'
        });
    }

    const { distanceCm, waterLevelCm, waterPercent } = values;
    if (![distanceCm, waterLevelCm, waterPercent].every(Number.isFinite)
        || distanceCm < 0 || waterLevelCm < 0 || waterPercent < 0 || waterPercent > 100
        || (body.distance_cm !== undefined && distanceCm > tankHeightCm)) {
        return res.status(400).json({
            ok: false,
            message: 'Distance must be between 0 and tank height; water level must be non-negative and percentage must be between 0 and 100.'
        });
    }

    latestReading = {
        distanceCm,
        waterLevelCm,
        waterPercent: Math.round(waterPercent * 100) / 100,
        tankHeightCm: body.distance_cm !== undefined ? tankHeightCm : (Number(body.tankHeightCm) || undefined),
        source: typeof body.source === 'string' && body.source.trim()
            ? body.source.trim().slice(0, 80)
            : (body.distance_cm !== undefined ? 'Tinkercad Browser Bridge' : 'Tinkercad Simulation'),
        updatedAt: new Date().toISOString()
    };

    // Broadcast the newest public sensor reading to connected HydroOS dashboards.
    req.app.get('io')?.emit('water-level:update', latestReading);

    return res.status(200).json({ ok: true, reading: latestReading });
});

export { router as waterLevelRoutes };
