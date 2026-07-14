import {
	IExecuteFunctions,
	ILoadOptionsFunctions,
	INodeExecutionData,
	INodePropertyOptions,
	INodeType,
	INodeTypeDescription,
	NodeConnectionTypes,
} from 'n8n-workflow';

export class WorkflowTriggers implements INodeType {
	description: INodeTypeDescription = {
		displayName: 'Workflow Triggers',
		name: 'workflowTriggers',
		icon: {
			light: 'file:../../icons/workflow-triggers.svg',
			dark: 'file:../../icons/workflow-triggers.dark.svg',
		},
		group: ['transform'],
		version: 1,
		description: 'Trigger specific Multiple Manual Trigger nodes programmatically',
		defaults: {
			name: 'Workflow Triggers',
		},
		inputs: [NodeConnectionTypes.Main],
		outputs: [NodeConnectionTypes.Main],
		credentials: [
			{
				name: 'n8nWorkflowTriggersApi',
				required: true,
			},
		],
		properties: [
			{
				displayName: 'Workflow',
				name: 'workflowId',
				type: 'options',
				typeOptions: {
					loadOptionsMethod: 'getWorkflows',
				},
				default: '',
				required: true,
				description: 'Select the workflow containing the Multiple Manual Trigger(s)',
			},
			{
				displayName: 'Trigger Node',
				name: 'triggerNode',
				type: 'options',
				typeOptions: {
					loadOptionsMethod: 'getTriggerNodes',
					loadOptionsDependsOn: ['workflowId'],
				},
				default: '',
				required: true,
				description: 'Select the Multiple Manual Trigger node to activate',
			},
			{
				displayName: 'Response Mode',
				name: 'responseMode',
				type: 'options',
				options: [
					{
						name: 'Only Success / Status',
						value: 'success',
						description: 'Returns only execution ID, status, and success boolean',
					},
					{
						name: 'Output of Specific Node',
						value: 'outputNode',
						description: 'Returns the JSON data output by a specific node in the workflow',
					},
					{
						name: 'All Nodes Run Data',
						value: 'allNodes',
						description: 'Returns full execution run data for all executed nodes',
					},
				],
				default: 'success',
				description: 'Choose what data to return from the execution',
			},
			{
				displayName: 'Output Node',
				name: 'outputNode',
				type: 'options',
				typeOptions: {
					loadOptionsMethod: 'getOutputNodes',
					loadOptionsDependsOn: ['workflowId'],
				},
				displayOptions: {
					show: {
						responseMode: ['outputNode'],
					},
				},
				default: '',
				required: true,
				description: 'Select the node whose output data you want to retrieve',
			},
			{
				displayName: 'Additional Fields',
				name: 'additionalFields',
				type: 'collection',
				placeholder: 'Add Field',
				default: {},
				options: [
					{
						displayName: 'Timeout (Seconds)',
						name: 'timeout',
						type: 'number',
						default: 60,
						description: 'Max time to wait for the triggered workflow to finish executing',
					},
					{
						displayName: 'Fail Node on Workflow Failure',
						name: 'failOnWorkflowFail',
						type: 'boolean',
						default: true,
						description: 'Whether to fail this node if the triggered workflow fails or crashes',
					},
				],
			},
		],
	};

	methods = {
		loadOptions: {
			async getWorkflows(this: ILoadOptionsFunctions): Promise<INodePropertyOptions[]> {
				const credentials = await this.getCredentials('n8nWorkflowTriggersApi');
				if (!credentials) {
					throw new Error('No credentials configured');
				}
				const baseUrl = (credentials.baseUrl as string).replace(/\/$/, '');
				const apiKey = credentials.apiKey as string;

				const response = await this.helpers.httpRequest({
					method: 'GET',
					url: `${baseUrl}/api/v1/workflows`,
					headers: {
						'X-N8N-API-KEY': apiKey,
					},
					json: true,
				});

				const workflows = response.data || [];
				const options: INodePropertyOptions[] = [];

				for (const wf of workflows) {
					const hasManualTrigger = !wf.nodes || wf.nodes.some((node: any) => node.type === 'multipleManualTrigger');
					if (hasManualTrigger) {
						options.push({
							name: wf.name || wf.id,
							value: wf.id,
						});
					}
				}
				return options;
			},

			async getTriggerNodes(this: ILoadOptionsFunctions): Promise<INodePropertyOptions[]> {
				const credentials = await this.getCredentials('n8nWorkflowTriggersApi');
				if (!credentials) {
					throw new Error('No credentials configured');
				}
				const baseUrl = (credentials.baseUrl as string).replace(/\/$/, '');
				const apiKey = credentials.apiKey as string;

				const workflowId = this.getCurrentNodeParameter('workflowId') as string;
				if (!workflowId) {
					return [];
				}

				const wf = await this.helpers.httpRequest({
					method: 'GET',
					url: `${baseUrl}/api/v1/workflows/${workflowId}`,
					headers: {
						'X-N8N-API-KEY': apiKey,
					},
					json: true,
				});

				const options: INodePropertyOptions[] = [];
				if (wf && wf.nodes) {
					for (const node of wf.nodes) {
						if (node.type === 'multipleManualTrigger') {
							options.push({
								name: node.name || 'Multiple Manual Trigger',
								value: node.name,
							});
						}
					}
				}
				return options;
			},

			async getOutputNodes(this: ILoadOptionsFunctions): Promise<INodePropertyOptions[]> {
				const credentials = await this.getCredentials('n8nWorkflowTriggersApi');
				if (!credentials) {
					throw new Error('No credentials configured');
				}
				const baseUrl = (credentials.baseUrl as string).replace(/\/$/, '');
				const apiKey = credentials.apiKey as string;

				const workflowId = this.getCurrentNodeParameter('workflowId') as string;
				if (!workflowId) {
					return [];
				}

				const wf = await this.helpers.httpRequest({
					method: 'GET',
					url: `${baseUrl}/api/v1/workflows/${workflowId}`,
					headers: {
						'X-N8N-API-KEY': apiKey,
					},
					json: true,
				});

				const options: INodePropertyOptions[] = [];
				if (wf && wf.nodes) {
					for (const node of wf.nodes) {
						options.push({
							name: `${node.name} (${node.type})`,
							value: node.name,
						});
					}
				}
				return options;
			},
		},
	};

	async execute(this: IExecuteFunctions): Promise<INodeExecutionData[][]> {
		const items = this.getInputData();
		const returnData: INodeExecutionData[] = [];

		const credentials = await this.getCredentials('n8nWorkflowTriggersApi');
		if (!credentials) {
			throw new Error('No credentials configured');
		}
		const baseUrl = (credentials.baseUrl as string).replace(/\/$/, '');
		const apiKey = credentials.apiKey as string;

		for (let i = 0; i < items.length; i++) {
			try {
				const workflowId = this.getNodeParameter('workflowId', i) as string;
				const triggerNode = this.getNodeParameter('triggerNode', i) as string;
				const responseMode = this.getNodeParameter('responseMode', i) as 'success' | 'outputNode' | 'allNodes';
				const outputNode = this.getNodeParameter('outputNode', i, '') as string;
				const timeout = this.getNodeParameter('additionalFields.timeout', i, 60) as number;
				const failOnWorkflowFail = this.getNodeParameter('additionalFields.failOnWorkflowFail', i, true) as boolean;

				let runResponse: any;
				try {
					runResponse = await this.helpers.httpRequest({
						method: 'POST',
						url: `${baseUrl}/rest/workflows/${workflowId}/run`,
						headers: {
							'X-N8N-API-KEY': apiKey,
						},
						body: {
							triggerNode,
						},
						json: true,
					});
				} catch (err) {
					throw new Error(`Failed to trigger workflow execution: ${err.message}`);
				}

				const executionId = runResponse.executionId || runResponse.id;
				if (!executionId) {
					throw new Error('No execution ID returned from workflow trigger.');
				}

				const startTime = Date.now();
				let finished = false;
				let executionDetails: any = null;

				while (Date.now() - startTime < timeout * 1000) {
					await new Promise((resolve) => setTimeout(resolve, 1000));

					try {
						executionDetails = await this.helpers.httpRequest({
							method: 'GET',
							url: `${baseUrl}/api/v1/executions/${executionId}`,
							headers: {
								'X-N8N-API-KEY': apiKey,
							},
							json: true,
						});

						if (executionDetails && executionDetails.finished === true) {
							finished = true;
							break;
						}
					} catch (pollErr) {
						// Continue polling on temporary error
					}
				}

				if (!finished) {
					throw new Error(`Execution timed out after ${timeout} seconds.`);
				}

				const status = executionDetails.status;
				if (failOnWorkflowFail && status !== 'success') {
					throw new Error(`Workflow execution failed with status: ${status}`);
				}

				let executionOutput: any = null;

				if (responseMode === 'success') {
					executionOutput = {
						success: status === 'success',
						status,
						executionId,
					};
				} else if (responseMode === 'allNodes') {
					executionOutput = {
						success: status === 'success',
						status,
						executionId,
						runData: executionDetails.data?.resultData?.runData || {},
					};
				} else if (responseMode === 'outputNode') {
					if (!outputNode) {
						throw new Error('Output Node name is required when Response Mode is set to Output Node.');
					}

					const runData = executionDetails.data?.resultData?.runData || {};
					const nodeRuns = runData[outputNode];

					if (!nodeRuns || nodeRuns.length === 0) {
						executionOutput = {
							success: status === 'success',
							status,
							executionId,
							message: `No execution data found for node "${outputNode}".`,
							data: [],
						};
					} else {
						const lastRun = nodeRuns[nodeRuns.length - 1];
						const nodeOutput = lastRun.data?.main?.[0] || [];
						const jsonItems = nodeOutput.map((item: any) => item.json || {});

						executionOutput = {
							success: status === 'success',
							status,
							executionId,
							node: outputNode,
							data: jsonItems,
						};
					}
				}

				returnData.push({ json: executionOutput });

			} catch (error) {
				if (this.continueOnFail()) {
					returnData.push({ json: { error: error.message } });
				} else {
					throw error;
				}
			}
		}

		return [returnData];
	}
}
