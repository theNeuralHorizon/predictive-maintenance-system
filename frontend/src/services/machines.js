/**
 * Simulated machines, and the failure rules of the AI4I 2020 dataset.
 * The readings are made up here. The predictions about them come from the API.
 */

const AMBIENT_OFFSET = { M: 0, L: -2, H: 2 };
const OVERSTRAIN_LIMIT = { L: 11000, M: 12000, H: 13000 };
const MAX_TOOL_WEAR = 250;

const between = (low, high) => low + Math.random() * (high - low);

export const nextReading = (previous, { machine, fault = false }) => {
    const wear = previous ? previous.tool_wear + (fault ? 5 : 0.8) : between(0, 50);
    const airTemp = 300 + AMBIENT_OFFSET[machine.charAt(0)] + between(-0.5, 0.5);

    return {
        product_id: machine,
        type: machine.charAt(0),
        air_temp: Number(airTemp.toFixed(2)),
        process_temp: Number((airTemp + between(9.5, 10.5)).toFixed(2)),
        rpm: Math.round(fault ? between(1330, 1400) : between(1450, 1600)),
        torque: Number((fault ? between(66, 72) : between(34, 46)).toFixed(2)),
        tool_wear: Number(Math.min(wear, MAX_TOOL_WEAR).toFixed(1))
    };
};

export const powerInWatts = ({ torque, rpm }) => torque * rpm * (2 * Math.PI / 60);

/** The dataset's own failure rules that this reading meets, in plain words. */
export const brokenRules = (reading) => {
    const rules = [];
    const power = powerInWatts(reading);
    const strain = reading.torque * reading.tool_wear;
    const strainLimit = OVERSTRAIN_LIMIT[reading.type];

    if (power < 3500) rules.push(`power is ${Math.round(power)} W, below the 3,500 W minimum`);
    if (power > 9000) rules.push(`power is ${Math.round(power)} W, above the 9,000 W maximum`);
    if (strain > strainLimit) rules.push(`torque times tool wear is ${Math.round(strain)}, above the limit of ${strainLimit} for a type ${reading.type} machine`);
    if (reading.process_temp - reading.air_temp < 8.6 && reading.rpm < 1380) rules.push('the machine is turning too slowly to shed its heat');
    if (reading.tool_wear >= 200) rules.push(`the tool has worn for ${reading.tool_wear} minutes, and tools in the dataset fail from about 200`);
    return rules;
};

export const explain = (packet) => {
    if (!packet.result) return 'No result came back from the prediction service, so this reading has not been checked.';

    const percent = `${(packet.result.failure_probability * 100).toFixed(0)}%`;
    const verdict = packet.result.prediction === 1
        ? `The model predicts a failure (${percent} probability).`
        : `The model does not predict a failure (${percent} probability).`;
    const rules = brokenRules(packet.sensor_data);
    const reasons = rules.length > 0
        ? `Checked against the dataset's failure rules: ${rules.join('; ')}.`
        : "This reading breaks none of the dataset's failure rules.";
    return `${verdict} ${reasons}`;
};
