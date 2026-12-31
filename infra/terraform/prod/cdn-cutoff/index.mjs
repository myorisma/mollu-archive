// Switches the asset CDN off when one of its cut-off alarms fires (cdn-cutoff.tf). A person
// switches it on again. The result goes to the asset alarm topic through the function's
// destinations.
//
// - An alarm in the state ALARM: the distribution is disabled; already off, nothing is written.
// - {"test": true}: the config is written back unchanged, which tries the rights and the code.
// - Anything else: it fails and changes nothing.

/** cf: { get(id) -> { DistributionConfig, ETag }, update({ Id, IfMatch, DistributionConfig }) }. */
export async function cutOff(event, cf, id) {
  const test = event?.test === true;
  const alarm = event?.source === 'aws.cloudwatch' && event.alarmData?.state?.value === 'ALARM';
  if (!test && !alarm) throw new Error(`Neither an alarm in ALARM nor a test: ${JSON.stringify(event)}`);

  const { DistributionConfig: config, ETag } = await cf.get(id);
  if (test) {
    await cf.update({ Id: id, IfMatch: ETag, DistributionConfig: config });
    return { distribution: id, result: 'test: config written back unchanged', enabled: config.Enabled };
  }
  if (!config.Enabled) return { distribution: id, result: 'already off', alarm: event.alarmData.alarmName };
  // An update replaces the whole config, so the one read is sent back with only Enabled changed.
  await cf.update({ Id: id, IfMatch: ETag, DistributionConfig: { ...config, Enabled: false } });
  return { distribution: id, result: 'switched off', alarm: event.alarmData.alarmName };
}

export async function handler(event) {
  // The SDK the Lambda runtime holds; loaded here so that the test needs none.
  const sdk = await import('@aws-sdk/client-cloudfront');
  const client = new sdk.CloudFrontClient({});
  const cf = {
    get: (Id) => client.send(new sdk.GetDistributionConfigCommand({ Id })),
    update: (input) => client.send(new sdk.UpdateDistributionCommand(input)),
  };
  return cutOff(event, cf, process.env.DISTRIBUTION_ID);
}
