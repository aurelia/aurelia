'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { describe, it } = require('node:test');
const {
  createCircleClient,
  downloadReport,
  readState,
  reportBenchmarkRun,
} = require('./benchmark-comment.cjs');
const triggerBenchmarkPipeline = require('./trigger-benchmark-pipeline.cjs');

const base = 'a'.repeat(40);
const head = 'b'.repeat(40);
const candidate = 'c'.repeat(40);
const pipeline = { id: '12345678-1234-4123-8123-123456789abc', number: 16145 };
const workflowId = '87654321-4321-4321-8321-cba987654321';
const comparison = { pullRequest: 2462, base, head, candidate };
const revisionComparison = {
  kind: 'revisions',
  pullRequest: 2462,
  base,
  candidate,
  head,
  prBase: 'd'.repeat(40),
  harness: 'e'.repeat(40),
  mergeParentsVerified: true,
};
const standaloneComparison = {
  ...revisionComparison,
  pullRequest: null,
  head: null,
  prBase: null,
  mergeParentsVerified: false,
};

void describe('benchmark pipeline trigger', () => {
  void it('allows both trusted workflows to publish their PR report', () => {
    for (const filename of ['trigger-circleci-pr-full.yml', 'trigger-circleci-bench.yml']) {
      const workflow = fs.readFileSync(path.resolve(__dirname, '..', 'workflows', filename), 'utf8');
      assert.match(
        workflow,
        /permissions:\r?\n  contents: read\r?\n  issues: write\r?\n  pull-requests: write/,
        `${filename} must allow its trusted reporter to update the PR comment`,
      );
    }
  });

  void it('passes the verified merge comparison to CircleCI and reporting', async () => {
    const github = comparisonGithub();
    let payload;
    let reported;
    const outputs = {};
    await triggerBenchmarkPipeline({
      github,
      context: context(),
      core: core(outputs),
      prNumber: '2462',
      profile: 'full',
      circleToken: 'secret',
      fetchImpl: async (_url, options) => {
        payload = JSON.parse(options.body);
        return response({ ...pipeline, state: 'pending' }, 201);
      },
      reporter: async input => { reported = input; },
    });

    assert.equal(payload.branch, 'pull/2462/merge');
    assert.equal(payload.parameters.benchmark_base_sha, base);
    assert.equal(payload.parameters.benchmark_head_sha, head);
    assert.equal(payload.parameters.benchmark_candidate_sha, candidate);
    assert.equal(reported.pipeline.id, pipeline.id);
    assert.deepEqual(reported.comparison, comparison);
    assert.equal(outputs.pipeline_id, pipeline.id);
  });
});

void describe('benchmark PR comment', () => {
  void it('publishes a trusted rendering of a successful report', async () => {
    const github = commentGithub();
    const result = await reportBenchmarkRun({
      github,
      context: context(),
      core: core(),
      circleToken: 'secret',
      pipeline,
      comparison,
      profile: 'full',
      resolveCurrentComparison: async () => comparison,
      fetchImpl: successfulCircleFetch(),
      sleep: async () => {},
      loadReportModule: async () => ({
        validateBenchmarkReport(report, expected) {
          assert.equal(report.schemaVersion, 1);
          assert.equal(expected.candidate, candidate);
        },
        formatBenchmarkReportMarkdown: () => 'TRUSTED REPORT\n',
      }),
    });

    assert.equal(result.status, 'success');
    assert.equal(github.comments.length, 1);
    assert.match(github.comments[0].body, /TRUSTED REPORT/);
    assert.equal(readState(github.comments[0].body).pipelineId, pipeline.id);
  });

  void it('publishes a validated report after a transient job-list 404 on a successful workflow', async () => {
    const github = commentGithub();
    const successfulFetch = successfulCircleFetch();
    const waits = [];
    let jobRequests = 0;
    let validationCount = 0;
    let freshnessChecks = 0;
    const result = await reportBenchmarkRun({
      github,
      context: context(),
      core: core(),
      circleToken: 'secret',
      pipeline,
      comparison,
      profile: 'full',
      resolveCurrentComparison: async () => { freshnessChecks++; return comparison; },
      fetchImpl: async (value, options) => {
        if (new URL(value).pathname === `/api/v2/workflow/${workflowId}/job`) {
          assert.equal(options.headers['Circle-Token'], 'secret');
          if (++jobRequests === 1) return response({ message: 'not ready' }, 404);
        }
        return successfulFetch(value, options);
      },
      sleep: async milliseconds => waits.push(milliseconds),
      loadReportModule: async () => ({
        validateBenchmarkReport(report, expected) {
          validationCount++;
          assert.equal(report.schemaVersion, 1);
          assert.deepEqual(expected, { ...comparison, profile: 'full' });
        },
        formatBenchmarkReportMarkdown() {
          assert.equal(validationCount, 1);
          return 'RECOVERED TRUSTED REPORT';
        },
      }),
    });

    assert.equal(result.status, 'success');
    assert.equal(jobRequests, 2);
    assert.equal(freshnessChecks, 2);
    assert.deepEqual(waits, [1000]);
    assert.match(github.comments[0].body, /RECOVERED TRUSTED REPORT/);
  });

  void it('reports a persistent job-list 403 safely without publishing unvalidated results', async () => {
    const github = commentGithub();
    const actions = core();
    const warnings = [];
    actions.warning = message => warnings.push(message);
    const successfulFetch = successfulCircleFetch();
    const waits = [];
    let jobRequests = 0;
    await assert.rejects(reportBenchmarkRun({
      github,
      context: context(),
      core: actions,
      circleToken: 'credential-secret',
      pipeline,
      comparison,
      profile: 'full',
      requestId: 100,
      resolveCurrentComparison: async () => comparison,
      fetchImpl: async (value, options) => {
        if (new URL(value).pathname === `/api/v2/workflow/${workflowId}/job`) {
          jobRequests++;
          assert.equal(options.headers['Circle-Token'], 'credential-secret');
          return response({ message: 'response-secret @everyone' }, 403);
        }
        return successfulFetch(value, options);
      },
      sleep: async milliseconds => waits.push(milliseconds),
      loadReportModule: async () => { assert.fail('failed reads must not load the formatter'); },
    }), error => {
      assert.equal(error.code, 'circle-api-failed');
      assert.match(error.message, /HTTP 403/);
      assert.ok(error.message.includes(`/workflow/${workflowId}/job`));
      assert.doesNotMatch(error.message, /credential-secret|response-secret|@everyone/);
      return true;
    });

    assert.equal(jobRequests, 5);
    assert.deepEqual(waits, [1000, 2000, 4000, 8000]);
    assert.match(warnings.join('\n'), /HTTP 403/);
    assert.doesNotMatch(warnings.join('\n'), /credential-secret|response-secret|@everyone/);
    assert.match(github.comments[0].body, /benchmark workflow completed successfully/);
    assert.match(github.comments[0].body, /reporter could not retrieve its results from CircleCI/);
    assert.ok(github.comments[0].body.includes('[Reporting log](https://github.com/aurelia/aurelia/actions/runs/100)'));
    assert.doesNotMatch(github.comments[0].body, /could not be validated|did not complete successfully|credential-secret|response-secret|@everyone/);
  });

  void it('marks a completed comparison as superseded when the PR moved', async () => {
    const github = commentGithub();
    const result = await reportBenchmarkRun({
      github,
      context: context(),
      core: core(),
      circleToken: 'secret',
      pipeline,
      comparison,
      profile: 'full',
      resolveCurrentComparison: async () => ({ ...comparison, head: 'd'.repeat(40) }),
      fetchImpl: successfulCircleFetch(),
      sleep: async () => {},
      loadReportModule: async () => { throw new Error('stale run must not load its artifact'); },
    });

    assert.equal(result.status, 'superseded');
    assert.match(github.comments[0].body, /completed after the PR base, head, or test merge changed/);
  });

  void it('rechecks staleness immediately before publishing numbers', async () => {
    const github = commentGithub();
    let checks = 0;
    const result = await reportBenchmarkRun({
      github,
      context: context(),
      core: core(),
      circleToken: 'secret',
      pipeline,
      comparison,
      profile: 'full',
      resolveCurrentComparison: async () => ++checks === 1
        ? comparison
        : { ...comparison, candidate: 'd'.repeat(40) },
      fetchImpl: successfulCircleFetch(),
      sleep: async () => {},
      loadReportModule: async () => ({
        validateBenchmarkReport() {},
        formatBenchmarkReportMarkdown: () => 'STALE NUMBERS',
      }),
    });

    assert.equal(result.status, 'superseded');
    assert.doesNotMatch(github.comments[0].body, /STALE NUMBERS/);
  });

  for (const field of ['harness', 'prBase', 'head', 'base', 'candidate']) {
    void it(`discards an explicit comparison when its ${field} changed during report download`, async () => {
      const github = commentGithub();
      let checks = 0;
      const result = await reportBenchmarkRun({
        github,
        context: context(),
        core: core(),
        circleToken: 'secret',
        pipeline,
        comparison: revisionComparison,
        profile: 'full',
        resolveCurrentComparison: async () => ++checks === 1
          ? revisionComparison
          : { ...revisionComparison, [field]: 'f'.repeat(40) },
        fetchImpl: successfulCircleFetch(),
        sleep: async () => {},
        loadReportModule: async () => ({
          validateBenchmarkReport(_report, expected) {
            assert.deepEqual(expected, { ...revisionComparison, profile: 'full' });
          },
          formatBenchmarkReportMarkdown: () => 'STALE NUMBERS',
        }),
      });

      assert.equal(result.status, 'superseded');
      assert.match(github.comments[0].body, /PR context or benchmark harness changed/);
      assert.doesNotMatch(github.comments[0].body, /STALE NUMBERS/);
    });
  }

  void it('publishes an explicit comparison with its complete comparison identity', async () => {
    const github = commentGithub();
    await reportBenchmarkRun({
      github,
      context: context(),
      core: core(),
      circleToken: 'secret',
      pipeline,
      comparison: revisionComparison,
      profile: 'full',
      resolveCurrentComparison: async () => revisionComparison,
      fetchImpl: successfulCircleFetch(),
      sleep: async () => {},
      loadReportModule: async () => ({
        validateBenchmarkReport(_report, expected) {
          assert.deepEqual(expected, { ...revisionComparison, profile: 'full' });
        },
        formatBenchmarkReportMarkdown: () => 'TRUSTED REVISION REPORT',
      }),
    });

    assert.match(github.comments[0].body, /TRUSTED REVISION REPORT/);
    const state = readState(github.comments[0].body);
    for (const [field, value] of Object.entries(revisionComparison)) assert.equal(state[field], value);
  });

  void it('distinguishes report validation failure from successful CircleCI execution', async () => {
    const github = commentGithub();
    await assert.rejects(reportBenchmarkRun({
      github,
      context: context(),
      core: core(),
      circleToken: 'secret',
      pipeline,
      comparison,
      profile: 'full',
      resolveCurrentComparison: async () => comparison,
      fetchImpl: successfulCircleFetch(),
      sleep: async () => {},
      loadReportModule: async () => ({
        validateBenchmarkReport() { throw new Error('untrusted @everyone payload'); },
        formatBenchmarkReportMarkdown() { assert.fail('invalid reports must not be formatted'); },
      }),
    }), /untrusted/);

    assert.match(github.comments[0].body, /benchmark workflow completed successfully/);
    assert.match(github.comments[0].body, /could not be validated or published/);
    assert.doesNotMatch(github.comments[0].body, /did not complete successfully|@everyone/);
  });

  for (const status of ['failed', 'error', 'unauthorized']) {
    void it(`reports preparation status ${status} without blaming its unrun dependants`, async () => {
      const github = commentGithub();
      const fetchImpl = circleFetch(new Map([
        ['/api/v2/pipeline/12345678-1234-4123-8123-123456789abc/workflow', {
          items: [{
            id: workflowId,
            name: 'benchmarks',
            pipeline_id: pipeline.id,
            project_slug: 'gh/aurelia/aurelia',
          }],
          next_page_token: null,
        }],
        [`/api/v2/workflow/${workflowId}`, {
          id: workflowId,
          pipeline_id: pipeline.id,
          project_slug: 'gh/aurelia/aurelia',
          status: 'failed',
        }],
        [`/api/v2/workflow/${workflowId}/job`, {
          // The failed /ci bench on #2473 stopped in prep; none of its measurements ran.
          items: [
            { name: 'install', status: 'success' },
            { name: 'bench_prep', status },
            { name: 'bench_realistic_refresh', status: 'not_run' },
            { name: 'bench_dependency_rotation', status: 'not_run' },
            { name: 'benchmark_report', status: 'not_run' },
            { name: 'canceled_job', status: 'canceled' },
          ],
          next_page_token: null,
        }],
      ]));

      await assert.rejects(reportBenchmarkRun({
        github,
        context: context(),
        core: core(),
        circleToken: 'secret',
        pipeline,
        comparison,
        profile: 'full',
        resolveCurrentComparison: async () => comparison,
        fetchImpl,
        sleep: async () => {},
      }), /workflow-failed/);
      assert.match(github.comments[0].body, /Failed jobs: `bench_prep`/);
      assert.doesNotMatch(
        github.comments[0].body,
        /`install`|`bench_realistic_refresh`|`bench_dependency_rotation`|`benchmark_report`|`canceled_job`/,
      );
    });
  }

  void it('reports cancellation without claiming that a job failed', async () => {
    const github = commentGithub();
    await assert.rejects(reportBenchmarkRun({
      github,
      context: context(),
      core: core(),
      circleToken: 'secret',
      pipeline,
      comparison,
      profile: 'full',
      resolveCurrentComparison: async () => comparison,
      fetchImpl: successfulCircleFetch({ workflowStatus: 'canceled' }),
      sleep: async () => {},
    }), /workflow-failed/);

    assert.match(github.comments[0].body, /benchmark workflow did not complete successfully/);
    assert.doesNotMatch(github.comments[0].body, /Failed jobs:/);
  });

  void it('does not let an older pipeline overwrite a newer owner', async () => {
    const github = commentGithub();
    const result = await reportBenchmarkRun({
      github,
      context: context(),
      core: core(),
      circleToken: 'secret',
      pipeline,
      comparison,
      profile: 'full',
      resolveCurrentComparison: async () => comparison,
      fetchImpl: successfulCircleFetch(),
      sleep: async () => {},
      loadReportModule: async () => ({
        validateBenchmarkReport() {},
        formatBenchmarkReportMarkdown() {
          const state = Buffer.from(JSON.stringify({ pipelineId: 'newer-pipeline' })).toString('base64url');
          github.comments[0].body = `<!-- aurelia-benchmark-report:v1 -->\n`
            + `<!-- aurelia-benchmark-state:${state} -->\n\nNewer run`;
          return 'OLDER REPORT';
        },
      }),
    });

    assert.equal(result.status, 'superseded');
    assert.doesNotMatch(github.comments[0].body, /OLDER REPORT/);
  });

  void it('does not claim the comment over a newer request id', async () => {
    const github = commentGithub();
    const state = Buffer.from(JSON.stringify({ requestId: 200, pipelineId: 'newer' })).toString('base64url');
    github.comments.push({
      id: 1,
      body: `<!-- aurelia-benchmark-report:v1 -->\n<!-- aurelia-benchmark-state:${state} -->`,
      user: { type: 'Bot', login: 'github-actions[bot]' },
    });
    const result = await reportBenchmarkRun({
      github,
      context: context(),
      core: core(),
      circleToken: 'secret',
      pipeline,
      comparison,
      profile: 'full',
      requestId: 100,
      resolveCurrentComparison: async () => comparison,
      fetchImpl: async () => { throw new Error('superseded request must not poll CircleCI'); },
    });

    assert.equal(result.status, 'superseded');
    assert.equal(readState(github.comments[0].body).requestId, 200);
  });

  void it('rejects report URLs outside CircleCI artifact hosting', async () => {
    await assert.rejects(
      downloadReport('https://example.com/report.json', 'secret', async () => response({})),
      /invalid-report-artifact/,
    );
  });

  void it('follows CircleCI storage redirects without forwarding its token', async () => {
    const requests = [];
    const report = await downloadReport(
      'https://output.circle-artifacts.com/report.json',
      'secret',
      async (value, options) => {
        requests.push({ value: String(value), headers: options.headers, redirect: options.redirect });
        return requests.length === 1
          ? response({}, 302, { location: 'https://storage.example.com/signed-report.json' })
          : response({ schemaVersion: 1 });
      },
    );

    assert.equal(report.schemaVersion, 1);
    assert.equal(requests.length, 2);
    assert.equal(requests[0].headers['Circle-Token'], 'secret');
    assert.equal(requests[0].redirect, 'manual');
    assert.equal(requests[1].value, 'https://storage.example.com/signed-report.json');
    assert.equal(requests[1].headers['Circle-Token'], undefined);
  });

  void it('rejects an insecure artifact redirect', async () => {
    await assert.rejects(
      downloadReport(
        'https://output.circle-artifacts.com/report.json',
        'secret',
        async () => response({}, 302, { location: 'http://storage.example.com/report.json' }),
      ),
      /invalid-report-artifact/,
    );
  });

  void it('stops reading a chunked report once it exceeds the size limit', async () => {
    const body = new ReadableStream({
      start(controller) {
        controller.enqueue(new Uint8Array(300 * 1024));
        controller.enqueue(new Uint8Array(300 * 1024));
        controller.close();
      },
    });
    await assert.rejects(
      downloadReport(
        'https://output.circle-artifacts.com/report.json',
        'secret',
        async () => ({
          ok: true,
          status: 200,
          headers: { get: () => null },
          body,
        }),
      ),
      /invalid-report-artifact/,
    );
  });

  void it('retries a throttled idempotent CircleCI request', async () => {
    let calls = 0;
    const waits = [];
    const client = createCircleClient({
      circleToken: 'secret',
      sleep: async milliseconds => waits.push(milliseconds),
      fetchImpl: async () => {
        calls++;
        return calls === 1
          ? response({}, 429, { 'retry-after': '2' })
          : response({ status: 'success' });
      },
    });

    assert.equal((await client.get('workflow/id')).status, 'success');
    assert.deepEqual(waits, [2000]);
  });

  void it('backs off for missing, blank, and invalid Retry-After headers without a terminal wait', async () => {
    const retryAfter = [undefined, ' ', 'invalid-delay', '-2', undefined];
    const waits = [];
    let calls = 0;
    const client = createCircleClient({
      circleToken: 'secret',
      sleep: async milliseconds => waits.push(milliseconds),
      fetchImpl: async () => {
        const header = retryAfter[calls++];
        return response({}, calls % 2 === 0 ? 429 : 503,
          header === undefined ? {} : { 'retry-after': header });
      },
    });

    await assert.rejects(client.get('workflow/id/job'), error => error.code === 'circle-api-failed');
    assert.equal(calls, 5);
    assert.deepEqual(waits, [1000, 2000, 4000, 8000]);
  });

  void it('honors numeric and HTTP-date Retry-After values with a one-minute cap', async () => {
    const now = Date.UTC(2026, 9, 9, 12);
    for (const [header, expectedWait] of [
      ['2.5', 2500],
      ['120', 60_000],
      [new Date(now + 3000).toUTCString(), 3000],
      [new Date(now + 120_000).toUTCString(), 60_000],
    ]) {
      const waits = [];
      let calls = 0;
      const client = createCircleClient({
        circleToken: 'secret',
        now: () => now,
        sleep: async milliseconds => waits.push(milliseconds),
        fetchImpl: async () => ++calls === 1
          ? response({}, 429, { 'retry-after': header })
          : response({ status: 'success' }),
      });

      assert.equal((await client.get('workflow/id')).status, 'success');
      assert.equal(calls, 2);
      assert.deepEqual(waits, [expectedWait], header);
    }
  });

  void it('keeps paginated read retries authenticated and excludes query tokens from errors', async () => {
    const waits = [];
    let calls = 0;
    const apiPath = 'workflow/id/job?page-token=query-secret';
    const client = createCircleClient({
      circleToken: 'credential-secret',
      sleep: async milliseconds => waits.push(milliseconds),
      fetchImpl: async (value, options) => {
        calls++;
        assert.equal(String(value), `https://circleci.com/api/v2/${apiPath}`);
        assert.equal(options.headers['Circle-Token'], 'credential-secret');
        return response({ message: 'response-secret' }, 401);
      },
    });

    await assert.rejects(client.get(apiPath), error => {
      assert.equal(error.code, 'circle-api-failed');
      assert.match(error.message, /HTTP 401/);
      assert.match(error.message, /CircleCI GET \/workflow\/id\/job/);
      assert.doesNotMatch(error.message, /\?|page-token|query-secret|credential-secret|response-secret/);
      return true;
    });
    assert.equal(calls, 5);
    assert.deepEqual(waits, [1000, 2000, 4000, 8000]);
  });

  void it('retains bounded network retries without exposing fetch error details', async () => {
    const waits = [];
    let calls = 0;
    const client = createCircleClient({
      circleToken: 'credential-secret',
      sleep: async milliseconds => waits.push(milliseconds),
      fetchImpl: async () => {
        calls++;
        throw new Error('network-secret https://example.com/?credential=credential-secret');
      },
    });

    await assert.rejects(client.get('workflow/id'), error => {
      assert.equal(error.code, 'circle-api-failed');
      assert.doesNotMatch(error.message, /network-secret|credential-secret|example\.com/);
      return true;
    });
    assert.equal(calls, 5);
    assert.deepEqual(waits, [1000, 2000, 4000, 8000]);
  });

  void it('retries failed JSON reads and reports persistent decode failures without exposing their content', async () => {
    for (const failedReads of [1, 5]) {
      const waits = [];
      let calls = 0;
      const client = createCircleClient({
        circleToken: 'credential-secret',
        sleep: async milliseconds => waits.push(milliseconds),
        fetchImpl: async (_value, options) => {
          calls++;
          assert.equal(options.headers['Circle-Token'], 'credential-secret');
          const result = response({ status: 'success' });
          if (calls <= failedReads) {
            result.json = async () => { throw new SyntaxError('Unexpected response-secret credential-secret'); };
          }
          return result;
        },
      });

      if (failedReads === 1) {
        assert.equal((await client.get('workflow/id/job')).status, 'success');
        assert.equal(calls, 2);
        assert.deepEqual(waits, [1000]);
      } else {
        await assert.rejects(client.get('workflow/id/job?page-token=query-secret'), error => {
          assert.equal(error.code, 'circle-api-failed');
          assert.match(error.message, /CircleCI GET \/workflow\/id\/job/);
          assert.match(error.message, /HTTP 200.*invalid JSON response/);
          assert.doesNotMatch(error.message, /response-secret|credential-secret|query-secret|page-token|Unexpected/);
          return true;
        });
        assert.equal(calls, 5);
        assert.deepEqual(waits, [1000, 2000, 4000, 8000]);
      }
    }
  });
});

void describe('standalone benchmark summary', () => {
  void it('publishes trusted results and artifact links without any GitHub issue API', async () => {
    const actions = core();
    const result = await reportBenchmarkRun({
      // No issue context or GitHub methods exist on a manual two-revision dispatch.
      github: {},
      context: { repo: context().repo },
      core: actions,
      circleToken: 'secret',
      pipeline,
      comparison: standaloneComparison,
      profile: 'full',
      resolveCurrentComparison: async () => standaloneComparison,
      fetchImpl: successfulCircleFetch(),
      sleep: async () => {},
      loadReportModule: async () => ({
        validateBenchmarkReport(report, expected) {
          assert.equal(report.schemaVersion, 1);
          assert.deepEqual(expected, { ...standaloneComparison, profile: 'full' });
        },
        formatBenchmarkReportMarkdown(_report, links) {
          assert.equal(links.artifacts, 'https://circleci.com/gh/aurelia/aurelia/123');
          assert.match(links.circleWorkflow, new RegExp(`/workflows/${workflowId}$`));
          return `TRUSTED REPORT\n[Artifacts](${links.artifacts})`;
        },
      }),
    });

    assert.equal(result.status, 'success');
    assert.equal(actions.summaries.length, 1);
    assert.match(actions.summaries[0], /TRUSTED REPORT\n\[Artifacts\]/);
  });

  void it('reports a failed manual workflow without any GitHub issue API', async () => {
    const actions = core();
    await assert.rejects(reportBenchmarkRun({
      github: {},
      context: { repo: context().repo },
      core: actions,
      circleToken: 'secret',
      pipeline,
      comparison: standaloneComparison,
      profile: 'full',
      resolveCurrentComparison: async () => standaloneComparison,
      fetchImpl: successfulCircleFetch({ workflowStatus: 'failed' }),
      sleep: async () => {},
    }), /workflow-failed/);

    assert.equal(actions.summaries.length, 1);
    assert.match(actions.summaries[0], /benchmark workflow did not complete successfully/);
    assert.doesNotMatch(actions.summaries[0], /benchmark workflow completed successfully/);
  });

  void it('rejects a spoofed report identity before rendering or publishing its numbers', async () => {
    const actions = core();
    await assert.rejects(reportBenchmarkRun({
      github: {},
      context: { repo: context().repo },
      core: actions,
      circleToken: 'secret',
      pipeline,
      comparison: standaloneComparison,
      profile: 'full',
      resolveCurrentComparison: async () => standaloneComparison,
      fetchImpl: successfulCircleFetch({ report: {
        schemaVersion: 1,
        comparison: { ...standaloneComparison, profile: 'full', harness: 'f'.repeat(40) },
      } }),
      sleep: async () => {},
      // Exercise the real trusted validator: matching framework SHAs alone are insufficient.
      loadReportModule: () => import('../../benchmarks/benchmark-report.mjs'),
    }), /comparison does not match the requested revisions/);

    assert.equal(actions.summaries.length, 1);
    assert.match(actions.summaries[0], /benchmark workflow completed successfully/);
    assert.doesNotMatch(actions.summaries[0], /comparison does not match/);
  });
});

function successfulCircleFetch({ workflowStatus = 'success', report = { schemaVersion: 1 } } = {}) {
  return circleFetch(new Map([
    ['/api/v2/pipeline/12345678-1234-4123-8123-123456789abc/workflow', {
        items: [{
          id: workflowId,
          name: 'benchmarks',
          pipeline_id: pipeline.id,
          project_slug: 'gh/aurelia/aurelia',
        }],
      next_page_token: null,
    }],
    [`/api/v2/workflow/${workflowId}`, {
      id: workflowId,
      pipeline_id: pipeline.id,
      project_slug: 'gh/aurelia/aurelia',
      status: workflowStatus,
    }],
    [`/api/v2/workflow/${workflowId}/job`, {
      items: [{
        name: 'benchmark_report-1',
        status: 'success',
        job_number: 123,
        project_slug: 'gh/aurelia/aurelia',
      }],
      next_page_token: null,
    }],
    ['/api/v2/project/gh/aurelia/aurelia/123/artifacts', {
      items: [{
        path: 'benchmark-report/benchmark-summary.json',
        node_index: 0,
        url: 'https://output.circle-artifacts.com/report.json',
      }],
      next_page_token: null,
    }],
    ['/report.json', report],
  ]));
}

function circleFetch(responses) {
  return async value => {
    const url = new URL(value);
    const body = responses.get(url.pathname);
    if (body === undefined) throw new Error(`Unexpected request ${url}`);
    return response(body);
  };
}

function response(body, status = 200, headers = {}) {
  const normalized = new Map(Object.entries(headers).map(([name, value]) => [name.toLowerCase(), value]));
  const text = JSON.stringify(body);
  return {
    ok: status >= 200 && status < 300,
    status,
    headers: { get: name => normalized.get(name.toLowerCase()) ?? null },
    body: new Blob([text]).stream(),
    json: async () => structuredClone(body),
    text: async () => text,
  };
}

function context() {
  return { repo: { owner: 'aurelia', repo: 'aurelia' }, issue: { number: 2462 }, runId: 100 };
}

function core(outputs = {}) {
  const summaries = [];
  let pendingSummary = '';
  return {
    summaries,
    summary: {
      addRaw(value) { pendingSummary += value; return this; },
      async write() { summaries.push(pendingSummary); pendingSummary = ''; },
    },
    info() {},
    setSecret() {},
    warning() {},
    setOutput(name, value) { outputs[name] = value; },
  };
}

function comparisonGithub() {
  return { rest: {
    pulls: { get: async () => ({ data: {
      state: 'open',
      mergeable: true,
      merge_commit_sha: candidate,
      base: { ref: 'master', sha: base, repo: { full_name: 'aurelia/aurelia' } },
      head: { sha: head, repo: { full_name: 'aurelia/aurelia' } },
    } }) },
    git: { getCommit: async () => ({ data: { parents: [{ sha: base }, { sha: head }] } }) },
    repos: { compareCommitsWithBasehead: async () => ({ data: { status: 'identical' } }) },
  } };
}

function commentGithub() {
  const comments = [];
  const github = {
    comments,
    paginate: async () => comments,
    rest: { issues: {
      listComments() {},
      async createComment({ body }) {
        const comment = {
          id: comments.length + 1,
          body,
          user: { type: 'Bot', login: 'github-actions[bot]' },
        };
        comments.push(comment);
        return { data: comment };
      },
      async updateComment({ comment_id: id, body }) {
        comments.find(comment => comment.id === id).body = body;
        return { data: comments.find(comment => comment.id === id) };
      },
      async getComment({ comment_id: id }) {
        return { data: comments.find(comment => comment.id === id) };
      },
    } },
  };
  return github;
}
