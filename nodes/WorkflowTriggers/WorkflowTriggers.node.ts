import {
	IDataObject,
	IExecuteFunctions,
	ILoadOptionsFunctions,
	INodeExecutionData,
	INodePropertyOptions,
	INodeType,
	INodeTypeDescription,
	NodeConnectionTypes,
	NodeOperationError,
} from 'n8n-workflow';

interface WorkflowNode {
	type: string;
	name: string;
}

interface WorkflowData {
	id: string;
	name: string;
	nodes?: WorkflowNode[];
}

interface ExecutionsResponse {
	status: string;
	finished: boolean;
	data?: {
		resultData?: {
			runData?: Record<string, Array<{
				data?: {
					main?: Array<Array<{
						json?: Record<string, unknown>;
					}>>;
				};
			}>>;
		};
	};
}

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
		subtitle: '={{$parameter["triggerNode"]}}',
		usableAsTool: true,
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
				displayName: 'Workflow Name or ID',
				name: 'workflowId',
				type: 'options',
				typeOptions: {
					loadOptionsMethod: 'getWorkflows',
				},
				default: '',
				required: true,
				description: 'Choose from the list, or specify an ID using an <a href="https://docs.n8n.io/code/expressions/">expression</a>',
			},
			{
				displayName: 'Trigger Node Name or ID',
				name: 'triggerNode',
				type: 'options',
				typeOptions: {
					loadOptionsMethod: 'getTriggerNodes',
					loadOptionsDependsOn: ['workflowId'],
				},
				default: '',
				required: true,
				description: 'Choose from the list, or specify an ID using an <a href="https://docs.n8n.io/code/expressions/">expression</a>',
			},
			{
				displayName: 'Response Mode',
				name: 'responseMode',
				type: 'options',
				options: [
					{
						name: 'All Nodes Run Data',
						value: 'allNodes',
						description: 'Returns full execution data for all executed nodes',
					},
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
				],
				default: 'success',
				description: 'Choose what data to return from the execution',
			},
			{
				displayName: 'Output Node Name or ID',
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
				description: 'Choose from the list, or specify an ID using an <a href="https://docs.n8n.io/code/expressions/">expression</a>',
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
					throw new NodeOperationError(this.getNode(), 'No credentials configured');
				}
				const baseUrl = (credentials.baseUrl as string).replace(/\/$/, '');

				const response = await this.helpers.httpRequestWithAuthentication.call(
					this,
					'n8nWorkflowTriggersApi',
					{
						method: 'GET',
						url: `${baseUrl}/api/v1/workflows`,
						json: true,
					},
				) as { data: WorkflowData[] };

				const workflows = response.data || [];
				const options: INodePropertyOptions[] = [];

				for (const wf of workflows) {
					const hasManualTrigger = !wf.nodes || wf.nodes.some((node) => node.type === 'multipleManualTrigger');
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
					throw new NodeOperationError(this.getNode(), 'No credentials configured');
				}
				const baseUrl = (credentials.baseUrl as string).replace(/\/$/, '');

				const workflowId = this.getCurrentNodeParameter('workflowId') as string;
				if (!workflowId) {
					return [];
				}

				const wf = await this.helpers.httpRequestWithAuthentication.call(
					this,
					'n8nWorkflowTriggersApi',
					{
						method: 'GET',
						url: `${baseUrl}/api/v1/workflows/${workflowId}`,
						json: true,
					},
				) as WorkflowData;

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
					throw new NodeOperationError(this.getNode(), 'No credentials configured');
				}
				const baseUrl = (credentials.baseUrl as string).replace(/\/$/, '');

				const workflowId = this.getCurrentNodeParameter('workflowId') as string;
				if (!workflowId) {
					return [];
				}

				const wf = await this.helpers.httpRequestWithAuthentication.call(
					this,
					'n8nWorkflowTriggersApi',
					{
						method: 'GET',
						url: `${baseUrl}/api/v1/workflows/${workflowId}`,
						json: true,
					},
				) as WorkflowData;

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
			throw new NodeOperationError(this.getNode(), 'No credentials configured');
		}
		const baseUrl = (credentials.baseUrl as string).replace(/\/$/, '');

		for (let i = 0; i < items.length; i++) {
			try {
				const workflowId = this.getNodeParameter('workflowId', i) as string;
				const triggerNode = this.getNodeParameter('triggerNode', i) as string;
				const responseMode = this.getNodeParameter('responseMode', i) as 'success' | 'outputNode' | 'allNodes';
				const outputNode = this.getNodeParameter('outputNode', i, '') as string;
				const timeout = this.getNodeParameter('additionalFields.timeout', i, 60) as number;
				const failOnWorkflowFail = this.getNodeParameter('additionalFields.failOnWorkflowFail', i, true) as boolean;

				let runResponse: { executionId?: string; id?: string };
				try {
					runResponse = await this.helpers.httpRequestWithAuthentication.call(
						this,
						'n8nWorkflowTriggersApi',
						{
							method: 'POST',
							url: `${baseUrl}/rest/workflows/${workflowId}/run`,
							body: {
								triggerNode,
							},
							json: true,
						},
					) as { executionId?: string; id?: string };
				} catch (err) {
					throw new NodeOperationError(this.getNode(), err as Error, { itemIndex: i });
				}

				const executionId = runResponse.executionId || runResponse.id;
				if (!executionId) {
					throw new NodeOperationError(this.getNode(), 'No execution ID returned from workflow trigger.', { itemIndex: i });
				}

				const startTime = Date.now();
				let finished = false;
				let executionDetails: ExecutionsResponse | null = null;

				while (Date.now() - startTime < timeout * 1000) {
					await new Promise((resolve) => setTimeout(resolve, 1000));

					try {
						executionDetails = await this.helpers.httpRequestWithAuthentication.call(
							this,
							'n8nWorkflowTriggersApi',
							{
								method: 'GET',
								url: `${baseUrl}/api/v1/executions/${executionId}`,
								json: true,
							},
						) as ExecutionsResponse;

						if (executionDetails && executionDetails.finished === true) {
							finished = true;
							break;
						}
					} catch {
						// Continue polling on temporary error
					}
				}

				if (!finished) {
					throw new NodeOperationError(this.getNode(), `Execution timed out after ${timeout} seconds.`, { itemIndex: i });
				}

				if (!executionDetails) {
					throw new NodeOperationError(this.getNode(), 'Could not retrieve execution details.', { itemIndex: i });
				}

				const status = executionDetails.status;
				if (failOnWorkflowFail && status !== 'success') {
					throw new NodeOperationError(this.getNode(), `Workflow execution failed with status: ${status}`, { itemIndex: i });
				}

				let executionOutput: IDataObject | null = null;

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
						throw new NodeOperationError(this.getNode(), 'Output Node name is required when Response Mode is set to Output Node.', { itemIndex: i });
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
						const jsonItems = nodeOutput.map((item) => item.json || {});

						executionOutput = {
							success: status === 'success',
							status,
							executionId,
							node: outputNode,
							data: jsonItems,
						};
					}
				}

				if (executionOutput) {
					returnData.push({
						json: executionOutput,
						pairedItem: {
							item: i,
						},
					});
				}

			} catch (error) {
				if (this.continueOnFail()) {
					returnData.push({
						json: { error: (error as Error).message },
						pairedItem: {
							item: i,
						},
					});
				} else {
					throw new NodeOperationError(this.getNode(), error as Error, { itemIndex: i });
				}
			}
		}

		return [returnData];
	}
}
