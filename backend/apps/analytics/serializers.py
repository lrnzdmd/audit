from rest_framework import serializers


class BreakdownItemSerializer(serializers.Serializer[dict[str, object]]):
    key = serializers.CharField()
    title = serializers.CharField()
    count = serializers.IntegerField()


class AnalyticsProjectSerializer(serializers.Serializer[dict[str, object]]):
    id = serializers.IntegerField()
    name = serializers.CharField()
    client_name = serializers.CharField()
    status = serializers.CharField()
    total_findings = serializers.IntegerField()
    open_findings = serializers.IntegerField()
    critical_findings = serializers.IntegerField()
    high_findings = serializers.IntegerField()


class AnalyticsOverviewSerializer(serializers.Serializer[dict[str, object]]):
    project_count = serializers.IntegerField()
    active_project_count = serializers.IntegerField()
    finding_count = serializers.IntegerField()
    open_finding_count = serializers.IntegerField()
    resolved_finding_count = serializers.IntegerField()
    critical_finding_count = serializers.IntegerField()
    high_finding_count = serializers.IntegerField()
    average_cvss = serializers.FloatField(allow_null=True)
    severity_counts = BreakdownItemSerializer(many=True)
    status_counts = BreakdownItemSerializer(many=True)
    category_counts = BreakdownItemSerializer(many=True)
    source_counts = BreakdownItemSerializer(many=True)
    projects = AnalyticsProjectSerializer(many=True)
